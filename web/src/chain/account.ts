import { contract, Keypair } from '@stellar/stellar-sdk';
import type { Network } from './network.ts';

/** Anyone who can sign: a throwaway test key, or a person's own wallet. */
export interface Signer {
  address: string;
  signTransaction: contract.SignTransaction;
}

export function keySigner(secret: string, network: Network): Signer {
  const keypair = Keypair.fromSecret(secret);
  return {
    address: keypair.publicKey(),
    signTransaction: contract.basicNodeSigner(keypair, network.passphrase).signTransaction,
  };
}

/** Creates the account on a test network with XLM in it. Does nothing if it already exists. */
export async function fundAccount(address: string, network: Network): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${network.friendbotUrl}?addr=${address}`).catch(() => undefined);
    if (response?.ok) return;
    const body = (await response?.text()) ?? '';
    if (/already funded|op_already_exists|createAccountAlreadyExist/i.test(body)) return;
    if (attempt === 4) {
      throw new Error(
        `The test network's faucet did not create the account (${response?.status ?? 'no reply'}). Try again in a minute.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
}
