// The Freighter browser extension, as an alternative to the throwaway keys.
import {
  isConnected,
  requestAccess,
  signTransaction,
  getNetworkDetails,
} from '@stellar/freighter-api';
import type { Signer } from './account.ts';
import type { Network } from './network.ts';

export async function connectWallet(network: Network): Promise<Signer> {
  const present = await isConnected();
  if (!present.isConnected) {
    throw new Error('Freighter was not found. Install the extension, or use the test reporters.');
  }
  const access = await requestAccess();
  if (access.error || !access.address) throw new Error('Freighter did not share an address.');
  const details = await getNetworkDetails();
  if (details.networkPassphrase !== network.passphrase) {
    throw new Error(`Switch Freighter to ${network.name} first.`);
  }
  return walletSigner(access.address, network);
}

export function walletSigner(address: string, network: Network): Signer {
  return {
    address,
    signTransaction: (xdr) =>
      signTransaction(xdr, { networkPassphrase: network.passphrase, address }),
  };
}
