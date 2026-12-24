// Uploads the built contract code and deploys the reference world, which keeps the real 24-hour
// rule. Build first: npm run contracts:build. Then: npm run deploy
import { readFileSync } from 'node:fs';
import {
  BASE_FEE,
  hash,
  Operation,
  rpc,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { fundAccount, keySigner } from '../web/src/chain/account.ts';
import { nativeTokenId, type Code, type Deployment } from '../web/src/chain/network.ts';
import { bytesToHex, createWorld } from '../web/src/chain/world.ts';
import { addresses, cast, chosenNetwork, newKeys, saveJson } from './files.ts';

const network = chosenNetwork();
const server = new rpc.Server(network.rpcUrl, { allowHttp: network.rpcUrl.startsWith('http://') });
/** About 180 days of 5-second ledgers: the longest a network lets an entry be kept alive. */
const KEEP_LEDGERS = 3_110_399;

const WASM = {
  recallList: 'recall_list',
  savings: 'savings',
  release: 'release',
  vaultBroken: 'vault_broken',
  vaultFixed: 'vault_fixed',
} satisfies Record<keyof Code, string>;

const keys = newKeys(network);
const players = cast(keys, network);
const uploader = keySigner(keys.curator, network);
await fundAccount(uploader.address, network);

async function submit(operation: xdr.Operation, footprint?: xdr.LedgerKey): Promise<string> {
  const builder = new TransactionBuilder(await server.getAccount(uploader.address), {
    fee: BASE_FEE,
    networkPassphrase: network.passphrase,
  })
    .addOperation(operation)
    .setTimeout(120);
  if (footprint) builder.setSorobanData(new SorobanDataBuilder().setReadOnly([footprint]).build());
  const prepared = await server.prepareTransaction(builder.build());
  const { signedTxXdr } = await uploader.signTransaction(prepared.toXDR());
  const sent = await server.sendTransaction(
    TransactionBuilder.fromXDR(signedTxXdr, network.passphrase),
  );
  if (sent.status === 'ERROR') throw new Error(`The network refused transaction ${sent.hash}.`);
  const done = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (done.status !== 'SUCCESS') throw new Error(`Transaction ${sent.hash}: ${done.status}`);
  return sent.hash;
}

const code = {} as Code;
for (const [name, file] of Object.entries(WASM) as [keyof Code, string][]) {
  const wasm = readFileSync(
    new URL(`../target/wasm32v1-none/release/${file}.wasm`, import.meta.url),
  );
  const codeHash = hash(wasm);
  await submit(Operation.uploadContractWasm({ wasm }));
  await submit(
    Operation.extendFootprintTtl({ extendTo: KEEP_LEDGERS }),
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: codeHash })),
  ).catch((error: unknown) => {
    // A network with a shorter maximum lifetime refuses; the entry keeps its default.
    if (network.name === 'testnet') throw error;
  });
  code[name] = bytesToHex(codeHash);
  console.log(`Uploaded ${file}: ${code[name]}`);
}

// The local network has no token contract for XLM until someone asks for one.
const token = nativeTokenId(network);
if (network.name === 'local') {
  const { Asset } = await import('@stellar/stellar-sdk');
  await submit(Operation.createStellarAssetContract({ asset: Asset.native() })).catch(() => {});
}

const world = await createWorld(network, code, players, {
  onStep: (step) => console.log(`${step.label}${step.hash ? `  ${step.hash}` : ''}`),
});

const deployment: Deployment = {
  network: network.name,
  token,
  code,
  reference: { ...world, ...addresses(players) },
};
saveJson(`${network.name}.json`, deployment);
console.log(`\nWritten to deployments/${network.name}.json`);
