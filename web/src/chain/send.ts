import type { contract } from '@stellar/stellar-sdk';

export interface Sent<T> {
  /** The transaction's hash, for the explorer. */
  hash: string;
  result: T;
}

/** A call that has not run yet: running it simulates the transaction. */
type Call<T> = () => Promise<contract.AssembledTransaction<T>>;

/**
 * Signs and sends a call, and waits for it to be in a ledger.
 *
 * A call is prepared against the last closed ledger and runs in a later one. A recall that lapses
 * in between changes which way the call goes, and the transaction then fails. A failed transaction
 * changed nothing, so it is prepared once more against the newer ledger.
 */
export async function send<T>(call: Call<T>): Promise<Sent<T>> {
  for (let attempt = 1; ; attempt++) {
    // A busy server is asked again for the simulation only.
    const transaction = await retrying(call);
    const others = transaction.needsNonInvokerSigningBy();
    if (others.length > 0) throw new MissingSignature(others);
    // `force`: a refused deposit changes no storage, and it still has to be on chain.
    const sent = await transaction.signAndSend({ force: true });
    const hash = sent.sendTransactionResponse?.hash;
    const status = sent.getTransactionResponse?.status;
    if (hash && status === 'SUCCESS') return { hash, result: sent.result };
    // Only a transaction the network reports as failed is safe to prepare again: one that is
    // still unconfirmed could yet go through.
    if (status !== 'FAILED' || attempt > 1) {
      throw new Error(`The transaction did not succeed${hash ? `: ${hash}` : ''}.`);
    }
  }
}

export async function read<T>(call: Call<T>): Promise<T> {
  return (await retrying(call)).result;
}

/** The public test server turns requests away when it is busy. Ask again, a little later. */
export async function retrying<T>(ask: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ask();
    } catch (error) {
      if (attempt >= attempts || !isBusy(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
}

export function isBusy(error: unknown): boolean {
  return /retry later|queue full|too many requests|status code 429|status code 503|network error|fetch failed|failed to fetch/i.test(
    messageOf(error),
  );
}

/** The RPC client throws plain objects as well as errors. */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : String(error);
}

export class MissingSignature extends Error {
  readonly needed: string[];
  constructor(needed: string[]) {
    super(`This needs the signature of ${needed.join(', ')}.`);
    this.name = 'MissingSignature';
    this.needed = needed;
  }
}

const RECALL_LIST_ERRORS: Record<number, string> = {
  1: 'The window and the bond must both be more than zero.',
  2: 'This account is not an admitted reporter on this list.',
  3: 'This code already has a live recall. Confirm it instead.',
  4: 'You filed this code once already. Another reporter has to file it.',
  5: 'There is no recall of this code to confirm.',
  6: 'The window passed. The recall has lapsed and its bond is forfeited.',
  7: 'This recall is already confirmed.',
  8: 'You cannot confirm your own recall. It takes a second reporter.',
  9: 'The reason is too long: 200 bytes at most.',
  10: 'That address is not a contract on this network.',
};

const VAULT_ERRORS: Record<number, string> = {
  1: 'The amount must be more than zero.',
  2: 'The vault does not hold that much for this saver.',
};

/** A sentence a person can act on, for anything a call can throw. */
export function explain(error: unknown, contractName: 'recall list' | 'vault' = 'vault'): string {
  if (isBusy(error)) return 'The test network is busy. Wait a moment and try again.';
  const message = messageOf(error);
  const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1];
  if (code) {
    const table = contractName === 'recall list' ? RECALL_LIST_ERRORS : VAULT_ERRORS;
    return table[Number(code)] ?? `The contract refused (error ${code}).`;
  }
  return message.split('\n')[0] ?? message;
}
