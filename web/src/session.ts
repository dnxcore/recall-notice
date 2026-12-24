// A visitor's own sandbox: throwaway test keys and the contracts deployed with them, kept in this
// browser only.
import { Keypair } from '@stellar/stellar-sdk';
import { keySigner, type Signer } from './chain/account.ts';
import type { World } from './chain/network.ts';
import type { Cast } from './chain/world.ts';
import { deployment, network } from './config.ts';

export const ROLES = [
  'curator',
  'appOwner',
  'publisher',
  'reporterAna',
  'reporterBen',
  'saver',
  'stranger',
] as const;
export type Role = (typeof ROLES)[number];
export type Keys = Record<Role, string>;

export interface Activity {
  at: number;
  text: string;
  tone: 'good' | 'refused' | 'bad' | 'plain';
  hash?: string;
}

export interface Sandbox {
  keys: Keys;
  world: World;
  /** A visitor's Freighter address, once admitted as a reporter. */
  wallet?: string;
  /** Code hashes (hex) the reporter desk shows. */
  watched: string[];
  log: Activity[];
}

// A new deployment has new code hashes, so sandboxes from an older one are dropped.
const KEY = `recall-notice:${network.name}:${Object.values(deployment.code).join('').slice(0, 32)}:${deployment.reference.recallList}`;

export function loadSandbox(): Sandbox | undefined {
  try {
    const stored = localStorage.getItem(KEY);
    return stored ? (JSON.parse(stored) as Sandbox) : undefined;
  } catch {
    return undefined;
  }
}

export function saveSandbox(sandbox: Sandbox | undefined): void {
  if (sandbox) localStorage.setItem(KEY, JSON.stringify(sandbox));
  else localStorage.removeItem(KEY);
}

export function newKeys(): Keys {
  return Object.fromEntries(ROLES.map((role) => [role, Keypair.random().secret()])) as Keys;
}

export function signer(keys: Keys, role: Role): Signer {
  return keySigner(keys[role], network);
}

export function cast(keys: Keys): Cast {
  return {
    curator: signer(keys, 'curator'),
    appOwner: signer(keys, 'appOwner'),
    publisher: signer(keys, 'publisher'),
    reporterAna: signer(keys, 'reporterAna'),
    reporterBen: signer(keys, 'reporterBen'),
  };
}
