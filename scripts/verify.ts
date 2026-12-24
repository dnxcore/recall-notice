// Checks every contract and transaction recorded in the repository against the network. Needs no
// keys and changes nothing: npm run verify
import { Contract, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { loadDeployment, loadJson, chosenNetwork } from './files.ts';
import { contractAt, type RecallList } from '../web/src/chain/contracts.ts';
import { DAY_SECONDS, type World } from '../web/src/chain/network.ts';
import { read } from '../web/src/chain/send.ts';
import { bytesToHex, hexToBytes } from '../web/src/chain/world.ts';

interface Evidence {
  shortClock: World;
  steps: { what: string; outcome: string; tx?: string }[];
}

const network = chosenNetwork();
const { code, reference } = loadDeployment(network);
const evidence = loadJson<Evidence>(`${network.name}-evidence.json`);
const horizon =
  network.name === 'testnet' ? 'https://horizon-testnet.stellar.org' : 'http://localhost:8000';

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}`);
  if (!ok) failures++;
}

const list = await contractAt<RecallList>(network, reference.recallList, code.recallList);
const codeOf = async (target: string) => {
  const found = await read(() => list.code_of({ target }));
  return found ? bytesToHex(found) : undefined;
};

console.log('Contracts run the code this repository records:');
for (const [name, world] of Object.entries({ reference, shortClock: evidence.shortClock })) {
  for (const [part, expected] of [
    ['recallList', code.recallList],
    ['savings', code.savings],
    ['release', code.release],
    ['vaultBroken', code.vaultBroken],
    ['vaultFixed', code.vaultFixed],
  ] as const) {
    check((await codeOf(world[part])) === expected, `${name} ${part} ${world[part]}`);
  }
}

console.log('\nThe reference list keeps the real rule and answers as described:');
const config = await read(() => list.config());
check(config.window === BigInt(DAY_SECONDS), `window is ${config.window} seconds`);
const trusted = [reference.reporterAna, reference.reporterBen];
const answer = async (target: string) => (await read(() => list.check({ target, trusted }))).tag;
check((await answer(reference.vaultBroken)) === 'Recalled', 'vault v1 is recalled');
check((await answer(reference.vaultFixed)) === 'Safe', 'vault v2 is safe');

console.log('\nEntries stay on the network:');
const server = new rpc.Server(network.rpcUrl, { allowHttp: network.rpcUrl.startsWith('http://') });
const { entries, latestLedger } = await server.getLedgerEntries(
  new Contract(reference.recallList).getFootprint(),
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hexToBytes(code.recallList) })),
);
const record = await server.getContractData(
  reference.recallList,
  xdr.ScVal.scvVec([
    nativeToScVal('Recall', { type: 'symbol' }),
    nativeToScVal(hexToBytes(code.vaultBroken)),
  ]),
);
for (const [label, until] of [
  ['recall list instance', entries[0]?.liveUntilLedgerSeq],
  ['recall list code', entries[1]?.liveUntilLedgerSeq],
  ['the recall of v1', record.liveUntilLedgerSeq],
] as const) {
  // A ledger closes about every 5 seconds.
  const days = Math.floor((((until ?? 0) - latestLedger) * 5) / DAY_SECONDS);
  // A private network has its own, shorter limits.
  if (network.name === 'testnet') check(days >= 90, `${label}: about ${days} more days`);
}

console.log('\nTransactions are in the ledger and succeeded:');
for (const step of evidence.steps) {
  if (!step.tx) continue;
  const response = await fetch(`${horizon}/transactions/${step.tx}`);
  const body = response.ok ? ((await response.json()) as { successful?: boolean }) : {};
  check(body.successful === true, `${step.outcome.padEnd(10)} ${step.tx}  ${step.what}`);
}

console.log(failures ? `\n${failures} checks failed.` : '\nEverything resolves.');
process.exit(failures ? 1 : 0);
