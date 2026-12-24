// Deploys a complete world from uploaded code: used by `npm run deploy` and by the page's
// "start a sandbox" button, so both run the same steps.
import { contract } from '@stellar/stellar-sdk';
import { fundAccount, type Signer } from './account.ts';
import { clientOptions, contractAt, type RecallList, type Release } from './contracts.ts';
import {
  BOND,
  DAY_SECONDS,
  nativeTokenId,
  TAG,
  type Code,
  type Network,
  type World,
} from './network.ts';
import { send } from './send.ts';

export interface Cast {
  curator: Signer;
  appOwner: Signer;
  publisher: Signer;
  reporterAna: Signer;
  reporterBen: Signer;
}

export interface Step {
  label: string;
  /** Absent for steps that are not contract transactions, such as funding accounts. */
  hash?: string;
  contractId?: string;
}

export function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function deploy(
  network: Network,
  signer: Signer,
  codeHash: string,
  args: Record<string, unknown>,
): Promise<{ contractId: string; hash: string }> {
  const call = () =>
    contract.Client.deploy(args, {
      ...clientOptions(network, signer),
      wasmHash: codeHash,
      format: 'hex',
    });
  const { hash, result } = await send(call);
  return { contractId: result.options.contractId, hash };
}

/**
 * `window` is in seconds. Leave it out for the real rule, 24 hours. The five accounts are funded
 * first, then three independent chains of transactions run side by side.
 */
export async function createWorld(
  network: Network,
  code: Code,
  cast: Cast,
  options: { window?: number; onStep?: (step: Step) => void } = {},
): Promise<World> {
  const { window, onStep = () => {} } = options;
  const token = nativeTokenId(network);
  const { curator, appOwner, publisher, reporterAna, reporterBen } = cast;

  const accounts = new Set(
    [curator, appOwner, publisher, reporterAna, reporterBen].map((s) => s.address),
  );
  await Promise.all([...accounts].map((address) => fundAccount(address, network)));
  onStep({ label: 'Funded the test accounts' });

  const created = async (
    label: string,
    signer: Signer,
    codeHash: string,
    args: Record<string, unknown>,
  ) => {
    const { contractId, hash } = await deploy(network, signer, codeHash, args);
    onStep({ label, hash, contractId });
    return contractId;
  };

  const recallList = created('Deployed the recall list', curator, code.recallList, {
    curator: curator.address,
    bond_token: token,
    bond: BOND,
    window: window === undefined ? undefined : BigInt(window),
  }).then(async (contractId) => {
    const list = await contractAt<RecallList>(network, contractId, code.recallList, curator);
    for (const [name, reporter] of [
      ['Ana', reporterAna],
      ['Ben', reporterBen],
    ] as const) {
      const { hash } = await send(() => list.add_reporter({ reporter: reporter.address }));
      onStep({ label: `Admitted reporter ${name}`, hash });
    }
    return contractId;
  });

  const vaults = (async () => {
    const vaultBroken = await created(
      'Deployed vault v1, the broken one',
      appOwner,
      code.vaultBroken,
      { token },
    );
    const vaultFixed = await created(
      'Deployed vault v2, the fixed one',
      appOwner,
      code.vaultFixed,
      { token },
    );
    const savings = await created('Deployed the savings app', appOwner, code.savings, {
      owner: appOwner.address,
      recall_list: await recallList,
      reporters: [reporterAna.address, reporterBen.address],
    });
    return { vaultBroken, vaultFixed, savings };
  })();

  const tagged = (async () => {
    const release = await created('Deployed the vault publisher', publisher, code.release, {
      publisher: publisher.address,
    });
    const handle = await contractAt<Release>(network, release, code.release, publisher);
    const published = await send(() =>
      handle.publish({ tag: TAG, code_hash: hexToBytes(code.vaultBroken) }),
    );
    onStep({ label: `Pointed the shared tag "${TAG}" at v1`, hash: published.hash });
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const deployed = await send(() => handle.deploy({ tag: TAG, salt, token }));
    onStep({
      label: 'Deployed a vault behind the tag',
      hash: deployed.hash,
      contractId: deployed.result,
    });
    return { release, vaultTagged: deployed.result };
  })();

  const [list, app, publisherSide] = await Promise.all([recallList, vaults, tagged]);
  return {
    recallList: list,
    ...app,
    ...publisherSide,
    window: window ?? DAY_SECONDS,
    bond: BOND.toString(),
  };
}
