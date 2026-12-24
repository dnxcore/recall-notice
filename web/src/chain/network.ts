import { Asset, Networks } from '@stellar/stellar-sdk';

export interface Network {
  name: 'testnet' | 'local';
  rpcUrl: string;
  passphrase: string;
  /** Creates and funds test accounts. Only test networks have one. */
  friendbotUrl: string;
  /** Where to look a transaction or contract up. The local network has no public explorer. */
  explorerUrl?: string;
}

export const NETWORKS: Record<Network['name'], Network> = {
  testnet: {
    name: 'testnet',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    passphrase: Networks.TESTNET,
    friendbotUrl: 'https://friendbot.stellar.org',
    explorerUrl: 'https://stellar.expert/explorer/testnet',
  },
  local: {
    name: 'local',
    rpcUrl: 'http://localhost:8000/rpc',
    passphrase: Networks.STANDALONE,
    friendbotUrl: 'http://localhost:8000/friendbot',
  },
};

/** Hashes of the uploaded contract code, in hex. */
export interface Code {
  recallList: string;
  savings: string;
  release: string;
  vaultBroken: string;
  vaultFixed: string;
}

/** One complete set of contracts: a recall list, the demo app and the vaults it calls. */
export interface World {
  recallList: string;
  savings: string;
  /** Publishes the shared tag that `vaultTagged` takes its code from. */
  release: string;
  vaultBroken: string;
  vaultFixed: string;
  vaultTagged: string;
  /** Seconds an unconfirmed recall counts. 86,400 is the real rule. */
  window: number;
  /** In stroops: 10,000,000 to one XLM. */
  bond: string;
}

/** The accounts that play each part in a world. */
export interface Addresses {
  curator: string;
  appOwner: string;
  publisher: string;
  reporterAna: string;
  reporterBen: string;
}

/** Written by `npm run deploy` to `deployments/<network>.json`. */
export interface Deployment {
  network: Network['name'];
  /** The XLM token contract, used for bonds and deposits. */
  token: string;
  code: Code;
  /** The 24-hour rule, as anyone would deploy it. */
  reference: World & Addresses;
}

export const DAY_SECONDS = 86_400;
export const BOND = 100n * 10_000_000n;
export const TAG = 'stable';

export function nativeTokenId(network: Network): string {
  return Asset.native().contractId(network.passphrase);
}
