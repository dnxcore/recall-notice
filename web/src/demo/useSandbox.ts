// The demo's state and actions. One transaction runs at a time, so that two clicks never use the
// same account's sequence number.
import { useCallback, useEffect, useRef, useState } from 'react';
import { fundAccount, type Signer } from '../chain/account.ts';
import {
  contractAt,
  type RecallList,
  type Release,
  type Savings,
  type Vault,
} from '../chain/contracts.ts';
import { TAG } from '../chain/network.ts';
import { explain, MissingSignature, send } from '../chain/send.ts';
import { connectWallet, walletSigner } from '../chain/wallet.ts';
import { createWorld, hexToBytes, type Step } from '../chain/world.ts';
import { deployment, network } from '../config.ts';
import {
  cast,
  loadSandbox,
  newKeys,
  saveSandbox,
  signer,
  type Activity,
  type Sandbox,
} from '../session.ts';
import { nameOf, xlm } from '../ui/logic.ts';
import { snapshot, type Snapshot, type VaultName } from './chainState.ts';

export const DEPOSIT = 10n * 10_000_000n;
const REFRESH_MS = 8000;

export type Actor = 'reporterAna' | 'reporterBen' | 'wallet';

export interface Line {
  text: string;
  tone: Activity['tone'];
  hash?: string;
}

export const VAULT_LABEL: Record<VaultName, string> = {
  vaultBroken: 'vault v1',
  vaultFixed: 'vault v2',
  vaultTagged: 'the tagged vault',
};

export function useSandbox() {
  const [sandbox, setSandbox] = useState<Sandbox | undefined>(loadSandbox);
  const [chain, setChain] = useState<Snapshot>();
  const [busy, setBusy] = useState<string>();
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string>();
  /** The last thing that happened at each place on the page. */
  const [lines, setLines] = useState<Record<string, Line>>({});
  const current = useRef(sandbox);

  const keep = useCallback((next: Sandbox | undefined) => {
    current.current = next;
    saveSandbox(next);
    setSandbox(next);
  }, []);

  const refresh = useCallback(async () => {
    const asked = current.current;
    if (!asked) return;
    try {
      const fresh = await snapshot(asked);
      if (current.current?.world.recallList !== asked.world.recallList) return;
      setChain(fresh);
      setError(undefined);
    } catch (problem) {
      setError(`Could not read the network: ${explain(problem)}`);
    }
  }, []);

  useEffect(() => {
    if (!sandbox?.world.recallList) return;
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [sandbox?.world.recallList, refresh]);

  const names = useCallback((): Record<string, string> => {
    const open = current.current;
    if (!open) return {};
    return {
      [signer(open.keys, 'reporterAna').address]: 'Ana',
      [signer(open.keys, 'reporterBen').address]: 'Ben',
      [signer(open.keys, 'saver').address]: 'the saver',
      [signer(open.keys, 'stranger').address]: 'a stranger',
      ...(open.wallet && { [open.wallet]: 'Your wallet' }),
    };
  }, []);

  function note(place: string, line: Line): void {
    setLines((old) => ({ ...old, [place]: line }));
    const open = current.current;
    if (open) keep({ ...open, log: [{ at: Date.now(), ...line }, ...open.log].slice(0, 60) });
  }

  /** Runs one action: at most one at a time, and its failure is shown where it was asked for. */
  async function run(
    label: string,
    place: string,
    contractName: 'recall list' | 'vault',
    action: (open: Sandbox) => Promise<Line>,
  ): Promise<void> {
    const open = current.current;
    if (!open || busy) return;
    setBusy(label);
    try {
      note(place, await action(open));
    } catch (problem) {
      note(place, { text: explain(problem, contractName), tone: 'bad' });
    }
    await refresh();
    setBusy(undefined);
  }

  async function start(window: number | undefined): Promise<void> {
    setBusy('Creating your sandbox');
    setError(undefined);
    setSteps([]);
    try {
      const keys = newKeys();
      const players = cast(keys);
      await Promise.all(
        [signer(keys, 'saver'), signer(keys, 'stranger')].map((s) =>
          fundAccount(s.address, network),
        ),
      );
      const world = await createWorld(network, deployment.code, players, {
        window,
        onStep: (step) => setSteps((old) => [...old, step]),
      });
      setLines({});
      setChain(undefined);
      keep({
        keys,
        world,
        watched: [deployment.code.vaultBroken, deployment.code.vaultFixed],
        log: [],
      });
    } catch (problem) {
      setError(`The sandbox was not created: ${explain(problem)}`);
    }
    setBusy(undefined);
  }

  function discard(): void {
    keep(undefined);
    setChain(undefined);
    setLines({});
    setSteps([]);
  }

  const app = (open: Sandbox, as: Signer) =>
    contractAt<Savings>(network, open.world.savings, deployment.code.savings, as);
  const list = (open: Sandbox, as: Signer) =>
    contractAt<RecallList>(network, open.world.recallList, deployment.code.recallList, as);
  const vaultAt = (address: string, as: Signer) =>
    contractAt<Vault>(network, address, deployment.code.vaultFixed, as);

  const deposit = (vault: VaultName) =>
    run(`Depositing into ${VAULT_LABEL[vault]}`, vault, 'vault', async (open) => {
      const saver = signer(open.keys, 'saver');
      const handle = await app(open, saver);
      const { hash, result } = await send(() =>
        handle.deposit({ saver: saver.address, vault: open.world[vault], amount: DEPOSIT }),
      );
      if (result.tag === 'Refused') {
        return {
          text: `Refused on chain: ${VAULT_LABEL[vault]} runs recalled code. No money moved.`,
          tone: 'refused',
          hash,
        };
      }
      return {
        text: `Deposited ${xlm(DEPOSIT)} into ${VAULT_LABEL[vault]}.`,
        tone: 'good',
        hash,
      };
    });

  const steal = (vault: VaultName) =>
    run(`A stranger tries to empty ${VAULT_LABEL[vault]}`, vault, 'vault', async (open) => {
      const saver = signer(open.keys, 'saver').address;
      const stranger = signer(open.keys, 'stranger');
      const handle = await vaultAt(open.world[vault], stranger);
      const amount = chain?.vaults[vault].saved ?? DEPOSIT;
      try {
        const { hash } = await send(() =>
          handle.withdraw({ owner: saver, to: stranger.address, amount }),
        );
        return {
          text: `The bug is real: a stranger took the saver's ${xlm(amount)} from ${VAULT_LABEL[vault]}.`,
          tone: 'bad',
          hash,
        };
      } catch (problem) {
        if (!(problem instanceof MissingSignature)) throw problem;
        return {
          text: `The stranger is stopped: ${VAULT_LABEL[vault]} asks for the saver's signature. Nothing was sent.`,
          tone: 'good',
        };
      }
    });

  const listenTo = (reporters: string[]) =>
    run('Changing whom the app listens to', 'listening', 'vault', async (open) => {
      const handle = await app(open, signer(open.keys, 'appOwner'));
      const { hash } = await send(() => handle.set_reporters({ reporters }));
      const who = reporters.map((address) => nameOf(address, names()));
      return {
        text: `The app now listens to ${who.join(' and ') || 'nobody'}.`,
        tone: 'plain',
        hash,
      };
    });

  const moveTag = (to: 'vaultBroken' | 'vaultFixed') =>
    run('Moving the shared tag', 'vaultTagged', 'vault', async (open) => {
      const handle = await contractAt<Release>(
        network,
        open.world.release,
        deployment.code.release,
        signer(open.keys, 'publisher'),
      );
      const { hash } = await send(() =>
        handle.publish({ tag: TAG, code_hash: hexToBytes(deployment.code[to]) }),
      );
      const version = to === 'vaultBroken' ? 'v1' : 'v2';
      return {
        text: `The publisher moved the tag to ${version}. Same address, different code.`,
        tone: 'plain',
        hash,
      };
    });

  const actorSigner = (open: Sandbox, actor: Actor): Signer =>
    actor === 'wallet' ? walletSigner(open.wallet!, network) : signer(open.keys, actor);

  const file = (actor: Actor, codeHash: string, reason: string) =>
    run('Filing the recall', 'desk', 'recall list', async (open) => {
      const reporter = actorSigner(open, actor);
      const handle = await list(open, reporter);
      const { hash } = await send(() =>
        handle.file({ reporter: reporter.address, code_hash: hexToBytes(codeHash), reason }),
      );
      const now = current.current!;
      if (!now.watched.includes(codeHash)) {
        keep({ ...now, watched: [...now.watched, codeHash] });
      }
      return {
        text: `${nameOf(reporter.address, names())} filed a recall and locked ${xlm(BigInt(open.world.bond))}.`,
        tone: 'refused',
        hash,
      };
    });

  const confirm = (actor: Actor, codeHash: string) =>
    run('Confirming the recall', 'desk', 'recall list', async (open) => {
      const reporter = actorSigner(open, actor);
      const handle = await list(open, reporter);
      const { hash, result } = await send(() =>
        handle.confirm({ reporter: reporter.address, code_hash: hexToBytes(codeHash) }),
      );
      return {
        text: `${nameOf(reporter.address, names())} confirmed. The recall now stays, and ${nameOf(result.filed_by, names())} has the bond back.`,
        tone: 'refused',
        hash,
      };
    });

  const useWallet = () =>
    run('Connecting Freighter', 'desk', 'recall list', async (open) => {
      const wallet = await connectWallet(network);
      await fundAccount(wallet.address, network);
      const handle = await list(open, signer(open.keys, 'curator'));
      const { hash } = await send(() => handle.add_reporter({ reporter: wallet.address }));
      keep({ ...current.current!, wallet: wallet.address });
      return { text: 'Your wallet is now an admitted reporter on this list.', tone: 'plain', hash };
    });

  return {
    sandbox,
    chain,
    busy,
    steps,
    error,
    lines,
    names,
    start,
    discard,
    refresh,
    deposit,
    steal,
    listenTo,
    moveTag,
    file,
    confirm,
    useWallet,
  };
}

export type SandboxHandle = ReturnType<typeof useSandbox>;
