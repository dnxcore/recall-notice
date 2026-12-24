// Plays the whole demo against the deployed contracts and records every transaction, so that
// anyone can check them: deployments/<network>-evidence.json. Run `npm run deploy` first: the
// story files recalls that stay on the list, so it needs a freshly deployed one.
import { Asset, Keypair, rpc } from '@stellar/stellar-sdk';
import { fundAccount, keySigner, type Signer } from '../web/src/chain/account.ts';
import {
  contractAt,
  type Outcome,
  type RecallList,
  type Release,
  type Savings,
  type Vault,
} from '../web/src/chain/contracts.ts';
import { TAG, type World } from '../web/src/chain/network.ts';
import { explain, read, send } from '../web/src/chain/send.ts';
import { createWorld, hexToBytes } from '../web/src/chain/world.ts';
import { cast, chosenNetwork, loadDeployment, loadKeys, saveJson } from './files.ts';

const SHORT_WINDOW = 60;
const AMOUNT = 10n * 10_000_000n;

const network = chosenNetwork();
const { code, reference } = loadDeployment(network);
const keys = loadKeys(network);
const players = cast(keys, network);
const saver = keySigner(keys.saver, network);
const stranger = keySigner(keys.stranger, network);
await Promise.all([saver, stranger].map((s) => fundAccount(s.address, network)));

interface Entry {
  world: 'reference' | 'shortClock';
  what: string;
  outcome: string;
  /** Absent when the call is refused in simulation and so never reaches the ledger. */
  tx?: string;
}
const steps: Entry[] = [];

function record(entry: Entry): void {
  steps.push(entry);
  console.log(`${entry.outcome.padEnd(10)} ${entry.what}  ${entry.tx ?? '(not sent)'}`);
}

function expect(outcome: Outcome, tag: Outcome['tag']): Outcome['tag'] {
  if (outcome.tag !== tag) throw new Error(`Expected ${tag}, got ${outcome.tag}.`);
  return outcome.tag;
}

async function handles(world: World, signer: Signer) {
  return {
    list: await contractAt<RecallList>(network, world.recallList, code.recallList, signer),
    app: await contractAt<Savings>(network, world.savings, code.savings, signer),
  };
}

async function deposit(
  name: Entry['world'],
  world: World,
  vault: string,
  what: string,
  tag: Outcome['tag'],
) {
  const { app } = await handles(world, saver);
  const { hash, result } = await send(() =>
    app.deposit({ saver: saver.address, vault, amount: AMOUNT }),
  );
  record({ world: name, what, outcome: expect(result, tag), tx: hash });
}

const ana = players.reporterAna;
const ben = players.reporterBen;
const broken = hexToBytes(code.vaultBroken);
const reason = 'withdraw does not require the owner to sign';

// --- The reference world: the real 24-hour rule. ---
const world: World = reference;
await deposit(
  'reference',
  world,
  world.vaultBroken,
  'Deposit into vault v1 before any recall',
  'Deposited',
);

const vault = await contractAt<Vault>(network, world.vaultBroken, code.vaultBroken, stranger);
const theft = await send(() =>
  vault.withdraw({ owner: saver.address, to: stranger.address, amount: AMOUNT }),
);
record({
  world: 'reference',
  what: "The bug: a stranger withdraws the saver's deposit from v1",
  outcome: 'Drained',
  tx: theft.hash,
});

const anaList = (await handles(world, ana)).list;
const filed = await send(() => anaList.file({ reporter: ana.address, code_hash: broken, reason }));
record({
  world: 'reference',
  what: "Ana recalls v1's code, locking 100 XLM",
  outcome: 'Filed',
  tx: filed.hash,
});

await deposit('reference', world, world.vaultBroken, 'Deposit into v1 is refused', 'Refused');
await deposit(
  'reference',
  world,
  world.vaultTagged,
  'Deposit into the tagged vault is refused too: same code',
  'Refused',
);
await deposit(
  'reference',
  world,
  world.vaultFixed,
  'Deposit into v2, the fixed vault, goes through',
  'Deposited',
);

const benList = (await handles(world, ben)).list;
const confirmed = await send(() => benList.confirm({ reporter: ben.address, code_hash: broken }));
record({
  world: 'reference',
  what: 'Ben confirms: the recall stays and Ana gets the bond back',
  outcome: 'Confirmed',
  tx: confirmed.hash,
});

const release = await contractAt<Release>(network, world.release, code.release, players.publisher);
for (const [hashHex, label, tag] of [
  [code.vaultFixed, 'v2', 'Deposited'],
  [code.vaultBroken, 'v1', 'Refused'],
] as const) {
  const moved = await send(() => release.publish({ tag: TAG, code_hash: hexToBytes(hashHex) }));
  record({
    world: 'reference',
    what: `The publisher moves the shared tag to ${label}`,
    outcome: 'Moved',
    tx: moved.hash,
  });
  await deposit(
    'reference',
    world,
    world.vaultTagged,
    `Same tagged address, code now ${label}`,
    tag,
  );
}

// --- A second world with a 60-second clock, to show a lapse without waiting a day. ---
const short = await createWorld(network, code, players, {
  window: SHORT_WINDOW,
  onStep: (step) => console.log(`  ${step.label}`),
});
const shortList = (await handles(short, ana)).list;
const early = await send(() =>
  shortList.file({ reporter: ana.address, code_hash: broken, reason }),
);
record({
  world: 'shortClock',
  what: 'Ana recalls v1 on a list with a 60-second window',
  outcome: 'Filed',
  tx: early.hash,
});
await deposit('shortClock', short, short.vaultBroken, 'Deposit into v1 is refused', 'Refused');

const lapsesAt = Number(early.result.lapses_at);
const server = new rpc.Server(network.rpcUrl, { allowHttp: network.rpcUrl.startsWith('http://') });
console.log('Waiting for the recall to lapse...');
while (Number((await server.getLatestLedger()).closeTime) <= lapsesAt + 5) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
await deposit(
  'shortClock',
  short,
  short.vaultBroken,
  'Nobody confirmed: the recall lapsed and v1 is accepted again',
  'Deposited',
);

const late = await (async () => {
  const lateList = (await handles(short, ben)).list;
  try {
    await send(() => lateList.confirm({ reporter: ben.address, code_hash: broken }));
  } catch (error) {
    return explain(error, 'recall list');
  }
  throw new Error('A lapsed recall was confirmed.');
})();
record({
  world: 'shortClock',
  what: `Ben tries to confirm too late: ${late}`,
  outcome: 'Rejected',
});

const held = await server.getAssetBalance(short.recallList, Asset.native(), network.passphrase);
const forfeited = held.balanceEntry?.amount;
if (forfeited !== short.bond)
  throw new Error(`Expected the list to hold the bond, got ${forfeited}.`);
record({
  world: 'shortClock',
  what: "Ana's 100 XLM bond is still locked in the list",
  outcome: 'Forfeited',
});

const view = await contractAt<RecallList>(network, world.recallList, code.recallList);
const verdict = await read(() => view.check({ target: world.vaultBroken, trusted: [ana.address] }));
if (verdict.tag !== 'Recalled') throw new Error('The confirmed recall should be in force.');

saveJson(`${network.name}-evidence.json`, {
  recordedAt: new Date().toISOString(),
  saver: saver.address,
  stranger: Keypair.fromSecret(keys.stranger).publicKey(),
  shortClock: short,
  steps,
});
console.log(`\nWritten to deployments/${network.name}-evidence.json`);
