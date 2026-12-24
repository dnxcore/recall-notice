import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { keySigner } from '../web/src/chain/account.ts';
import { NETWORKS, type Deployment, type Network } from '../web/src/chain/network.ts';
import type { Cast } from '../web/src/chain/world.ts';

const file = (name: string) => new URL(`../deployments/${name}`, import.meta.url);

/** `npm run deploy` means testnet. `npm run deploy -- local` means the local network. */
export function chosenNetwork(): Network {
  const name = process.argv[2] ?? 'testnet';
  if (name === 'local' || name === 'testnet') return NETWORKS[name];
  throw new Error(`Unknown network "${name}". Use "testnet" or "local".`);
}

export function loadJson<T>(name: string): T {
  if (!existsSync(file(name)))
    throw new Error(`deployments/${name} is missing. Run: npm run deploy`);
  return JSON.parse(readFileSync(file(name), 'utf8')) as T;
}

export function saveJson(name: string, value: unknown): void {
  mkdirSync(file('.'), { recursive: true });
  writeFileSync(file(name), JSON.stringify(value, null, 2) + '\n');
}

export const loadDeployment = (network: Network) => loadJson<Deployment>(`${network.name}.json`);

const ROLES = [
  'curator',
  'appOwner',
  'publisher',
  'reporterAna',
  'reporterBen',
  'saver',
  'stranger',
] as const;
export type Role = (typeof ROLES)[number];

/** New test keys, kept in a git-ignored file so that later scripts can act in the same parts. */
export function newKeys(network: Network): Record<Role, string> {
  const keys = Object.fromEntries(ROLES.map((role) => [role, Keypair.random().secret()]));
  saveJson(`${network.name}.keys.json`, keys);
  return keys as Record<Role, string>;
}

export function loadKeys(network: Network): Record<Role, string> {
  return loadJson(`${network.name}.keys.json`);
}

export function cast(keys: Record<Role, string>, network: Network): Cast {
  const as = (role: Role) => keySigner(keys[role], network);
  return {
    curator: as('curator'),
    appOwner: as('appOwner'),
    publisher: as('publisher'),
    reporterAna: as('reporterAna'),
    reporterBen: as('reporterBen'),
  };
}

export function addresses(players: Cast) {
  return {
    curator: players.curator.address,
    appOwner: players.appOwner.address,
    publisher: players.publisher.address,
    reporterAna: players.reporterAna.address,
    reporterBen: players.reporterBen.address,
  };
}
