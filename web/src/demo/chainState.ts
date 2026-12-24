// Reads everything the demo shows from the chain.
import { rpc } from '@stellar/stellar-sdk';
import {
  contractAt,
  type Notice,
  type RecallList,
  type Release,
  type Savings,
  type Vault,
  type Verdict,
} from '../chain/contracts.ts';
import { TAG } from '../chain/network.ts';
import { read } from '../chain/send.ts';
import { bytesToHex, hexToBytes } from '../chain/world.ts';
import { deployment, network } from '../config.ts';
import { signer, type Sandbox } from '../session.ts';

export const VAULTS = ['vaultBroken', 'vaultFixed', 'vaultTagged'] as const;
export type VaultName = (typeof VAULTS)[number];

export interface VaultState {
  codeHash: string;
  verdict: Verdict;
  /** The saver's balance in this vault. */
  saved: bigint;
}

export interface Snapshot {
  vaults: Record<VaultName, VaultState>;
  /** The latest recall of each watched code hash. */
  recalls: Record<string, Notice | undefined>;
  /** Whose recalls the savings app obeys. */
  listening: string[];
  /** XLM, in stroops. */
  balances: Record<string, bigint>;
  /** The code the shared tag points at. */
  tag: string;
}

const server = new rpc.Server(network.rpcUrl, { allowHttp: network.rpcUrl.startsWith('http://') });

/** A classic account's XLM. */
async function balanceOf(address: string): Promise<bigint> {
  return (await server.getAccountEntry(address)).balance;
}

export async function snapshot(sandbox: Sandbox): Promise<Snapshot> {
  const { world, keys, watched, wallet } = sandbox;
  const code = deployment.code;
  const [list, app, release] = await Promise.all([
    contractAt<RecallList>(network, world.recallList, code.recallList),
    contractAt<Savings>(network, world.savings, code.savings),
    contractAt<Release>(network, world.release, code.release),
  ]);
  const saver = signer(keys, 'saver').address;
  const [listening, tagHash] = await Promise.all([
    read(() => app.reporters()),
    read(() => release.version({ tag: TAG })),
  ]);

  const vaults = await Promise.all(
    VAULTS.map(async (name): Promise<[VaultName, VaultState]> => {
      const address = world[name];
      const [codeHash, verdict, vault] = await Promise.all([
        read(() => list.code_of({ target: address })),
        read(() => list.check({ target: address, trusted: listening })),
        // All three vaults have the same interface, whatever code the tag points at.
        contractAt<Vault>(network, address, code.vaultFixed),
      ]);
      const saved = await read(() => vault.balance({ owner: saver }));
      return [name, { codeHash: bytesToHex(codeHash!), verdict, saved }];
    }),
  );

  const recalls = await Promise.all(
    watched.map(async (hash) => [
      hash,
      await read(() => list.recall({ code_hash: hexToBytes(hash) })),
    ]),
  );

  const accounts = [
    signer(keys, 'reporterAna').address,
    signer(keys, 'reporterBen').address,
    saver,
    signer(keys, 'stranger').address,
    ...(wallet ? [wallet] : []),
  ];
  const balances = await Promise.all(
    accounts.map(async (address) => [address, await balanceOf(address)]),
  );

  return {
    vaults: Object.fromEntries(vaults) as Record<VaultName, VaultState>,
    recalls: Object.fromEntries(recalls) as Record<string, Notice | undefined>,
    listening,
    balances: Object.fromEntries(balances) as Record<string, bigint>,
    tag: tagHash ? bytesToHex(tagHash) : '',
  };
}
