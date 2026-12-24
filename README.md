https://github.com/user-attachments/assets/a01fcbae-7db6-4313-a4eb-239030538ee2

# Recall Notice

When a contract is found unsafe, a trusted reporter files one recall, and every app that checks the list refuses to call that code.

Stellar Hacks: Full Orbit · Soroban on testnet · MIT

![The savings app refusing a deposit into recalled code, next to the reporter desk](docs/screenshot.png)

```bash
git clone https://github.com/dnxcore/recall-notice && cd recall-notice && npm ci && npm run dev
```

Open the address it prints and press **Create my sandbox**. You need Node 22.18 or later and a network connection. No Rust, wallet, sign-up or secret keys.

## The problem

A bug is found at 3 a.m. in a contract that a savings app calls. The app's team is asleep. Until someone wakes up and pauses the app or ships a change, every deposit goes into broken code. A published advisory does not help by itself: a person at each app still has to read it and act.

- One flaw often sits in many contracts at once. In December 2023 [thirdweb reported](https://blog.thirdweb.com/security-vulnerability) a flaw involving a common open-source library in its pre-built contracts. Its 6 December update said its tool had helped mitigate over 8,000 contracts across 43 chains, and that it knew of two cases where unmitigated contracts were exploited. [OpenZeppelin disclosed](https://www.openzeppelin.com/news/arbitrary-address-spoofing-vulnerability-erc2771context-multicall-public-disclosure) the same issue that week: the library got fixed releases, but contracts already deployed still had to be dealt with one by one.
- Soroban is not exempt. A [February 2026 advisory](https://github.com/stellar/rs-soroban-sdk/security/advisories/GHSA-4chv-4c6w-w254), rated high, concerns a bug in the Soroban SDK's macros that is compiled into a contract and needs that contract to be rebuilt.
- Since Protocol 28, the code behind an address can change without the address changing, when a contract takes its code from a shared tag ([CAP-85](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0085.md)). Trusting an address is not enough; an app has to look at the code it is about to run.

We have not interviewed app teams or reporters, and we found no study of how long apps keep calling a contract after a flaw is public. The sources show the hazard, not measured demand.

## Who it is for

- **A team whose contract calls contracts it did not write**: a savings app, a router, an aggregator, a payment agent's wallet. They add one call, name the reporters they listen to, and their contract stops using recalled code without anyone being awake.
- **Reporters**: audit firms, protocol security teams and incident responders who learn of a flaw first and today can only announce it.

## How it works

```mermaid
flowchart LR
  R1[Reporter] -- "file(code hash), locks a bond" --> L[(Recall list)]
  R2[Second reporter] -- "confirm: stays, bond returned" --> L
  U[Saver] -- deposit --> A[Savings app]
  A -- "check(vault, my reporters)" --> L
  L -- "reads vault's live code hash" --> V[Vault]
  A -- "Safe: deposit" --> V
  A -- "Recalled: publish 'refused', move nothing" --> U
```

**The recall list** ([`contracts/recall-list`](contracts/recall-list/src/lib.rs)) keeps recalls by **code hash**, so one recall covers every contract running that code.

- Only reporters admitted by the list's curator can file or confirm.
- Filing locks a bond (100 XLM in the demo).
- An unconfirmed recall **lapses after 24 hours** and the bond stays locked in the contract for good. No function can move it.
- A second reporter's confirmation makes the recall permanent and returns the bond.
- A reporter can file a given code hash only once, so one key cannot keep an app stopped by filing again.

**The check** ([`crates/recall-check`](crates/recall-check/src/lib.rs)) is one call, made in the same transaction as the call it protects. The list reads the target's code hash with `Address::executable()`, which follows a shared tag to the code in force now. It answers `Safe` or `Recalled`, counting only recalls signed by a reporter the app named.

**The refusal** is returned, not raised. A failed transaction leaves no event, so the demo app publishes `refused` and succeeds, and anyone can inspect it.

### Who becomes a reporter, and why would an app listen?

There are two separate decisions, made by different people.

1. **The curator of a list decides who may write to it.** A curator would be whoever a community already trusts to vouch for security researchers, for example a foundation or a security alliance, ideally as a multisig account. The curator cannot make any app refuse anything and cannot lift a recall.
2. **Each app decides whom it obeys**, by address. It might name its own auditor and one other firm.

What an app hands over is deliberately small. A reporter can only make it *stop*: a recall never touches funds. One reporter on their own can stop it for at most 24 hours per piece of code, and pays the bond if no other reporter agrees. A permanent stop takes two signatures from the list's panel, at least one of them a reporter the app chose, and the app's owner can stop listening at any time.

This is the weakest part of the case for adoption: it works only if reporters with a reputation to protect take part, and none has been asked yet.

## Try it

`npm run dev`, then in the page:

1. **Create my sandbox.** Throwaway keys are made in your browser, funded by the testnet faucet, and used to deploy your own recall list, savings app and three vaults. About half a minute.
2. Press **Deposit** on vault v1, then **Try to steal it**. Vault v1 is broken on purpose: `withdraw` never asks the owner to sign.
3. In the reporter desk, press **File recall**. Deposit again: it is refused on chain. Vault v2, the fixed code, still works.
4. Switch to **Ben** and **Confirm**. Ana gets the bond back.
5. On the **tagged vault**, move the shared tag to v2 and back, and watch the same address turn safe and recalled.

The sandbox uses a **short demo clock** (3 minutes by default, labelled on screen) so that you can watch a lapse. The real default is 24 hours, which you can also choose.

**Add your Freighter wallet** admits your own address as a third reporter. This path has not been tested with the extension installed.

The **Add the check** page asks any list about any contract without keys, and **Recorded run** lists the transactions below.

## Check it on testnet

A run recorded with the real 24-hour rule. `npm run verify` checks every id and transaction here against the network, and CI runs it too.

| Contract | Id |
| --- | --- |
| Recall list | [`CBN3S7ML…3QSCA`](https://stellar.expert/explorer/testnet/contract/CBN3S7ML6RZZYV4I7QHQSKC7ILR2M5L4PK2RZX6BZHK4GMD3ZCE3QSCA) |
| Savings app | [`CC3XM64Z…VDSOJ`](https://stellar.expert/explorer/testnet/contract/CC3XM64Z3K56TNEFB57TLAOOVLI4YDJ73EYJSGAWCUTDUAMSDY5VDSOJ) |
| Vault v1, broken | [`CDVBYAWL…4MS2`](https://stellar.expert/explorer/testnet/contract/CDVBYAWLA6DXM4C4QZXDMFJ46EXTXW3JCTXZVYYFQTSTQWM6YEF54MS2) |
| Vault v2, fixed | [`CBDA4PI6…QWWW`](https://stellar.expert/explorer/testnet/contract/CBDA4PI6BSUPJVM3ODCRBWJL4TZZV3EOEV2XC7OXSJDZPMB3BNGKQWWW) |
| Tagged vault | [`CDFJRHEG…JLPE`](https://stellar.expert/explorer/testnet/contract/CDFJRHEGOIC3CWHC6H3Z2OBAOIDSSG4YOGBKWOKRTLNAADSJ7MRGJLPE) |
| Vault publisher | [`CCZQABCW…XD4C`](https://stellar.expert/explorer/testnet/contract/CCZQABCWBTPIHPZFGD3JRB3BW2G7CDTVYWGVRST3R6FOWXRBN5CDXD4C) |

| What happened | Transaction |
| --- | --- |
| A stranger takes a deposit from vault v1 (the bug) | [`501acf44…`](https://stellar.expert/explorer/testnet/tx/501acf44c0cca1cddc3a47251e80ddd0c5489845fa70cb8070b5d312e34dd4a5) |
| Ana files a recall | [`660b1580…`](https://stellar.expert/explorer/testnet/tx/660b158040a29bc10d712db003c4047e7a821f11167b02acd10c441325ab2b45) |
| **Deposit into v1 refused** | [`61ee2fca…`](https://stellar.expert/explorer/testnet/tx/61ee2fcae732a8b6ad992aca0794ac412555730c272e75324b6dc1bf4588a27b) |
| Deposit into v2 goes through | [`663c773c…`](https://stellar.expert/explorer/testnet/tx/663c773cdfadfc4dd4faace56d065c4cdbcfad72dfdb503cca811a137719d101) |
| Ben confirms, bond returned | [`7019b5a7…`](https://stellar.expert/explorer/testnet/tx/7019b5a788c50f9604381bca5a32b6faa01c24d0e8366ce4bad9a10ce1208893) |
| Tagged vault refused: same code | [`8d546fa4…`](https://stellar.expert/explorer/testnet/tx/8d546fa4ab1557e9aed9a7a2ce0c16f1f4e7609ea3f3670583274f4561917ab3) |
| Tag moved to v2, same address accepted | [`5b1a34c8…`](https://stellar.expert/explorer/testnet/tx/5b1a34c8ddc105ce61964667af01abaa57e8067147436b0019a573b23a099f43) |
| Tag moved back, same address refused | [`a8bdd65b…`](https://stellar.expert/explorer/testnet/tx/a8bdd65b03d9b7afd7825482ff69f1c188db913e9ed5a1f4f64d45d4d0d239d5) |
| On a 60-second list: refused while pending | [`6c86b2bf…`](https://stellar.expert/explorer/testnet/tx/6c86b2bf72249e73a28310a86739eb0d38ec5f3e76c547f63dc59118bbd42353) |
| Nobody confirmed: it lapsed, deposit accepted | [`798db6e3…`](https://stellar.expert/explorer/testnet/tx/798db6e36ebdc6763ebf4ca543ef9786d647097cbfff0c4f4df9f13d095ecf05) |

The full record is in [`deployments/testnet-evidence.json`](deployments/testnet-evidence.json). Contract instances, code and recall entries were extended to about 180 days when written on 24 December 2026. Testnet can be reset, which would remove them; `npm run deploy` makes new ones.

With the Stellar CLI you can ask the list yourself. Any funded testnet address works as the source, and nothing is sent:

```bash
stellar contract invoke --network testnet --send=no --source-account GDMRCJSYQONOVFPTQKMDH2JV7ESB4GG6M7H5T4BJJO5LWLE7BHYOWGZN --id CBN3S7ML6RZZYV4I7QHQSKC7ILR2M5L4PK2RZX6BZHK4GMD3ZCE3QSCA -- check --target CDVBYAWLA6DXM4C4QZXDMFJ46EXTXW3JCTXZVYYFQTSTQWM6YEF54MS2 --trusted '["GD6LE35HQY2HRVCYQTTDRUISDGA5UT4D4POUYCCTL3OKFFSUEOPWHUIA"]'
```

## Add the check to your contract

The crate is used from this repository; it is not published on crates.io.

```toml
[dependencies.recall-check]
git = "https://github.com/dnxcore/recall-notice"
```

```rust
use recall_check::Verdict;

// list: the recall list you trust. reporters: whose recalls you obey.
match recall_check::check(&env, &list, &vault, &reporters) {
    Verdict::Safe => {
        VaultClient::new(&env, &vault).deposit(&saver, &amount);
    }
    Verdict::Recalled(notice) => {
        // Publish an event and return, so the refusal shows on chain.
    }
}
```

`recall_check::require_safe` does the same and fails the whole transaction instead, with error `9001`. [`contracts/savings`](contracts/savings/src/lib.rs) is the complete example, including letting the app's owner change reporters. The crate needs `soroban-sdk` 30.

## Build, test and deploy it yourself

Needs Rust (the toolchain file picks 1.97.0 with `wasm32v1-none`) and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.

```bash
npm ci
npm run contracts:test   # build the wasm, then all contract tests
npm run check && npm test
npx playwright install chromium && npm run test:browser   # real transactions on testnet
```

- **Contract tests** cover the list's rules, including the 24-hour default to the second and the bond on confirm and lapse. [`crates/integration`](crates/integration/tests/wasm.rs) runs the built wasm: the bug and its fix, refusals, each app's choice of reporters, the lapse, and a shared tag moving in both directions.
- **Web tests** cover the page's logic. **Browser tests** drive the real page through the whole story.
- **CI** runs formatting, lints and contract tests; web checks and build; the whole product on a private Stellar network in Docker with browser tests; and `npm run verify` against testnet.

To deploy your own: `npm run contracts:build && npm run deploy && npm run story && npm run verify`. This overwrites `deployments/testnet*.json`. To run without testnet, start Docker and use `npm run demo:local`.

## What is simulated

- **The vaults** are stand-ins written for this demo. Vault v1's bug is real code with a real missing check; no real project's contract is named or targeted.
- **The reporters** Ana and Ben are two keys that you, or our script, control.
- **Money** is testnet XLM, which has no value, so the bond deters nobody here.
- **The clock** is shortened where labelled. Some of the waiting for transactions is cut from the video.

## Limits

- Only apps that added the check are protected. Someone calling a recalled contract directly is not stopped.
- A recall covers one exact code hash. A recompiled or slightly changed copy of the same flaw needs its own recall.
- The check looks at the contract you name, not at contracts it calls in turn, and not behind a contract that forwards calls elsewhere. Built-in asset contracts have no code to recall.
- A confirmed recall cannot be lifted. Fixed code has a new hash; for a mistaken recall, the app stops listening to whoever signed it.
- A recall on the list does not freeze anything. The app decides what to refuse: the demo refuses deposits and leaves withdrawals to the vault, so people can get their money out.
- The curator chooses the panel. A dishonest curator working with a reporter you listen to could make that reporter's recall permanent; the curator alone cannot stop you.
- While a recall is pending, others cannot file the same hash; they can confirm it.
- A transaction prepared while a recall is pending and run after it lapses fails, moving nothing. It has to be prepared again; the page does that once by itself, and your app's client should too.
- Nobody is paid to report, and nothing checks that a recall is true. A person decides to file.
- The contracts are not audited.

## Prior work

The idea of recording facts about code by its hash is not new, and several pieces exist separately:

- [wasm-notary](https://github.com/KingDavid9999/wasm-notary) (testnet) stores scan attestations per code hash and attester; its gate refuses unless a trusted, recent, clean attestation exists. It asks for proof of safety before use; Recall Notice allows use until someone recalls.
- [Ancla](https://github.com/Psybre/Ancla) (testnet) pins code hashes inside a smart account and has a registry with temporary council suspensions and permanent revocation by several signers, the closest mechanics we found.
- [Dome](https://github.com/DOME-security/Dome-contracts) keeps a curated known-bad list of file hashes that contracts can query; a [kind for Wasm hashes is proposed](https://github.com/DOME-security/Dome-contracts/issues/40).
- [SoroGuard](https://github.com/bldalex21-hub/soroguard) records audit results by code hash.
- [soroban-advisory-watch](https://github.com/soroban-advisory-watch/soroban-advisory-watch) finds contracts that may be affected by SDK advisories, off chain.
- On Ethereum-style chains, [protocol-registry](https://github.com/cofund-org/protocol-registry) marks addresses frozen from hack feeds, read off chain.

What Recall Notice adds is the combination aimed at one moment: any contract can ask in one call, just before using another contract, about the code that will actually run; each app names its own reporters; a lone report expires and costs its author; and the refusal is itself on chain. We found no Soroban project doing all four. The search was web and GitHub searches on 24 December 2026, not an exhaustive review, and the hackathon's build list is private.

## Layout

```
contracts/recall-list   the recall list
contracts/savings       the demo app that asks before it deposits
contracts/vault-*       the broken vault and the fixed one (one line apart)
contracts/release       publishes a vault behind a shared tag
crates/recall-check     what another developer adds
crates/vault-core       the vaults' shared bookkeeping
crates/integration      tests on the built wasm
web/                    the page (React) and the shared chain code
scripts/                deploy, story, verify, private network
deployments/            testnet contract ids and transactions
```

## License

[MIT](LICENSE)
