// Typed handles on the contracts. The shapes mirror `contracts/*/src` and `crates/recall-check`;
// the encoding itself is read from the deployed code, so it cannot drift from it.
import { contract } from '@stellar/stellar-sdk';
import type { Signer } from './account.ts';
import type { Network } from './network.ts';

export interface Notice {
  code_hash: Uint8Array;
  reason: string;
  filed_by: string;
  filed_at: bigint;
  confirmed_by: string | null | undefined;
  /** Absent once a second reporter has confirmed. The SDK decodes "none" as null. */
  lapses_at: bigint | null | undefined;
}

export type Verdict =
  { tag: 'Safe'; values: void } | { tag: 'Recalled'; values: readonly [Notice] };
export type Outcome =
  { tag: 'Deposited'; values: readonly [bigint] } | { tag: 'Refused'; values: readonly [Notice] };

export interface ListConfig {
  curator: string;
  bond_token: string;
  bond: bigint;
  window: bigint;
}

/** A contract method: takes named arguments and gives back a simulated transaction. */
type Method<Args, Out> = (args: Args) => Promise<contract.AssembledTransaction<Out>>;
type Getter<Out> = () => Promise<contract.AssembledTransaction<Out>>;

export interface RecallList {
  add_reporter: Method<{ reporter: string }, null>;
  remove_reporter: Method<{ reporter: string }, null>;
  file: Method<{ reporter: string; code_hash: Uint8Array; reason: string }, Notice>;
  confirm: Method<{ reporter: string; code_hash: Uint8Array }, Notice>;
  recall: Method<{ code_hash: Uint8Array }, Notice | undefined>;
  code_of: Method<{ target: string }, Uint8Array | undefined>;
  is_reporter: Method<{ reporter: string }, boolean>;
  config: Getter<ListConfig>;
  check: Method<{ target: string; trusted: string[] }, Verdict>;
}

export interface Savings {
  set_reporters: Method<{ reporters: string[] }, null>;
  reporters: Getter<string[]>;
  recall_list: Getter<string>;
  deposit: Method<{ saver: string; vault: string; amount: bigint }, Outcome>;
}

export interface Vault {
  deposit: Method<{ from: string; amount: bigint }, bigint>;
  withdraw: Method<{ owner: string; to: string; amount: bigint }, bigint>;
  balance: Method<{ owner: string }, bigint>;
}

export interface Release {
  publish: Method<{ tag: string; code_hash: Uint8Array }, null>;
  version: Method<{ tag: string }, Uint8Array | undefined>;
  deploy: Method<{ tag: string; salt: Uint8Array; token: string }, string>;
}

export function clientOptions(network: Network, signer?: Signer) {
  return {
    rpcUrl: network.rpcUrl,
    networkPassphrase: network.passphrase,
    allowHttp: network.rpcUrl.startsWith('http://'),
    ...(signer && { publicKey: signer.address, signTransaction: signer.signTransaction }),
  };
}

const specs = new Map<string, Promise<contract.Spec>>();

/** The interface of uploaded code, fetched once. */
function specOf(network: Network, codeHash: string): Promise<contract.Spec> {
  const key = `${network.name}:${codeHash}`;
  let spec = specs.get(key);
  if (!spec) {
    spec = contract.Client.fromWasmHash(codeHash, {
      ...clientOptions(network),
      contractId: '',
    }).then((client) => client.spec);
    spec.catch(() => specs.delete(key));
    specs.set(key, spec);
  }
  return spec;
}

/**
 * A handle on the contract at `contractId` that runs the code with `codeHash`. Without a signer it
 * can only read. The hash is passed in so that contracts behind a shared tag work too.
 */
export async function contractAt<T>(
  network: Network,
  contractId: string,
  codeHash: string,
  signer?: Signer,
): Promise<T> {
  const spec = await specOf(network, codeHash);
  return new contract.Client(spec, { ...clientOptions(network, signer), contractId }) as T;
}
