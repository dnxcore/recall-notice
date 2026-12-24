import testnet from '../../deployments/testnet.json' with { type: 'json' };
import testnetEvidence from '../../deployments/testnet-evidence.json' with { type: 'json' };
import { NETWORKS, type Deployment, type Network, type World } from './chain/network.ts';

/** `VITE_NETWORK=local` points the page at a private network (see `npm run demo:local`). */
const name: Network['name'] = import.meta.env.VITE_NETWORK === 'local' ? 'local' : 'testnet';
const local = import.meta.glob<Deployment>('../../deployments/local.json', {
  eager: true,
  import: 'default',
});
const found = name === 'local' ? Object.values(local)[0] : (testnet as Deployment);
if (!found) throw new Error('No local deployment yet. Run: npm run demo:local');

export const network: Network = NETWORKS[name];
export const deployment: Deployment = found;

export interface Evidence {
  recordedAt: string;
  saver: string;
  stranger: string;
  shortClock: World;
  steps: { world: 'reference' | 'shortClock'; what: string; outcome: string; tx?: string }[];
}

export const evidence: Evidence | undefined =
  name === 'testnet' ? (testnetEvidence as Evidence) : undefined;
