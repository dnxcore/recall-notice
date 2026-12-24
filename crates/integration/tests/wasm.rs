//! The whole product on the built wasm, as it is deployed. Build first:
//! `stellar contract build && cargo test -p integration` (or `npm run contracts:test`).

use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

mod recall_list {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/recall_list.wasm");
}
mod savings {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/savings.wasm");
}
mod release {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/release.wasm");
}
mod broken {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/vault_broken.wasm");
}
mod fixed {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/vault_fixed.wasm");
}

const XLM: i128 = 10_000_000;
const START: u64 = 1_800_000_000;
const DAY: u64 = 86_400;

struct World<'a> {
    env: Env,
    token: TokenClient<'a>,
    list: recall_list::Client<'a>,
    app: savings::Client<'a>,
    broken: Address,
    fixed: Address,
    saver: Address,
    ana: Address,
    ben: Address,
}

/// A list with the real 24 hour rule, a savings app listening to Ana and Ben, and both vaults.
fn world<'a>() -> World<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let mint = StellarAssetClient::new(&env, &asset.address());
    let [curator, owner, saver, ana, ben] = core::array::from_fn(|_| Address::generate(&env));

    let list_id = env.register(
        recall_list::WASM,
        (curator, asset.address(), 100 * XLM, None::<u64>),
    );
    let list = recall_list::Client::new(&env, &list_id);
    for reporter in [&ana, &ben] {
        list.add_reporter(reporter);
        mint.mint(reporter, &(1_000 * XLM));
    }
    mint.mint(&saver, &(1_000 * XLM));
    let app_id = env.register(
        savings::WASM,
        (
            owner,
            list_id,
            soroban_sdk::vec![&env, ana.clone(), ben.clone()],
        ),
    );
    World {
        token: TokenClient::new(&env, &asset.address()),
        broken: env.register(broken::WASM, (asset.address(),)),
        fixed: env.register(fixed::WASM, (asset.address(),)),
        app: savings::Client::new(&env, &app_id),
        env,
        list,
        saver,
        ana,
        ben,
    }
}

impl World<'_> {
    fn code_of(&self, target: &Address) -> BytesN<32> {
        self.list.code_of(target).unwrap()
    }

    fn file(&self, reporter: &Address, target: &Address) {
        let reason = String::from_str(&self.env, "withdraw does not check the owner");
        self.list.file(reporter, &self.code_of(target), &reason);
    }

    fn refused(&self, vault: &Address) -> bool {
        match self.app.deposit(&self.saver, vault, &(10 * XLM)) {
            savings::Outcome::Refused(_) => true,
            savings::Outcome::Deposited(_) => false,
        }
    }

    fn after(&self, seconds: u64) {
        self.env.ledger().set_timestamp(START + seconds);
    }
}

#[test]
fn the_bug_is_real_and_the_fix_closes_it() {
    let w = world();
    w.app.deposit(&w.saver, &w.broken, &(10 * XLM));
    w.app.deposit(&w.saver, &w.fixed, &(10 * XLM));
    let thief = Address::generate(&w.env);

    // From here on nobody signs anything.
    w.env.set_auths(&[]);
    broken::Client::new(&w.env, &w.broken).withdraw(&w.saver, &thief, &(10 * XLM));
    assert_eq!(w.token.balance(&thief), 10 * XLM);

    let vault = fixed::Client::new(&w.env, &w.fixed);
    assert!(vault.try_withdraw(&w.saver, &thief, &(10 * XLM)).is_err());
    assert_eq!(vault.balance(&w.saver), 10 * XLM);
}

#[test]
fn a_recalled_vault_is_refused_on_chain_and_the_fixed_one_is_not() {
    let w = world();
    assert!(!w.refused(&w.broken));
    w.file(&w.ana, &w.broken);

    let before = w.token.balance(&w.saver);
    assert!(w.refused(&w.broken));
    assert_eq!(w.token.balance(&w.saver), before, "a refusal moves nothing");

    assert!(!w.refused(&w.fixed));
}

#[test]
fn a_refusal_publishes_an_event() {
    let w = world();
    w.file(&w.ana, &w.broken);
    assert!(w.refused(&w.broken));

    let events = w.env.events().all().filter_by_contract(&w.app.address);
    let [event] = events.events() else {
        panic!("expected one event from the app");
    };
    let soroban_sdk::xdr::ContractEventBody::V0(body) = &event.body;
    let refused = soroban_sdk::xdr::ScSymbol("refused".try_into().unwrap());
    assert_eq!(body.topics[0], soroban_sdk::xdr::ScVal::Symbol(refused));
}

#[test]
fn each_app_chooses_whose_recalls_it_obeys() {
    let w = world();
    w.app
        .set_reporters(&soroban_sdk::vec![&w.env, w.ben.clone()]);
    w.file(&w.ana, &w.broken);
    assert!(!w.refused(&w.broken), "the app does not listen to Ana");

    // Ben's signature brings the recall to the apps that listen to Ben.
    w.list.confirm(&w.ben, &w.code_of(&w.broken));
    assert!(w.refused(&w.broken));

    w.app.set_reporters(&soroban_sdk::vec![&w.env]);
    assert!(!w.refused(&w.broken), "an app that listens to nobody");
}

#[test]
fn unconfirmed_recalls_lapse_after_24_hours_and_confirmed_ones_do_not() {
    let w = world();
    w.file(&w.ana, &w.broken);
    w.after(DAY - 1);
    assert!(w.refused(&w.broken));
    w.after(DAY);
    assert!(!w.refused(&w.broken));

    w.file(&w.ben, &w.broken);
    w.list.confirm(&w.ana, &w.code_of(&w.broken));
    w.after(100 * DAY);
    assert!(w.refused(&w.broken));
}

#[test]
fn a_recall_follows_the_code_behind_a_shared_tag() {
    let w = world();
    let publisher = Address::generate(&w.env);
    let release_id = w.env.register(release::WASM, (publisher,));
    let release = release::Client::new(&w.env, &release_id);
    let v1 = w.code_of(&w.broken);
    let v2 = w.code_of(&w.fixed);
    let tag = String::from_str(&w.env, "stable");

    release.publish(&tag, &v1);
    let tagged = release.deploy(
        &tag,
        &BytesN::from_array(&w.env, &[7; 32]),
        &w.token.address,
    );
    assert_eq!(w.code_of(&tagged), v1);
    assert!(!w.refused(&tagged));

    w.file(&w.ana, &w.broken);
    assert!(w.refused(&tagged), "same code, another address");

    // The publisher moves the tag: same address, new code.
    release.publish(&tag, &v2);
    assert_eq!(w.code_of(&tagged), v2);
    assert!(!w.refused(&tagged));

    // And back again: an address that was safe a moment ago is refused.
    release.publish(&tag, &v1);
    assert!(w.refused(&tagged));
}

#[test]
fn built_in_tokens_are_safe_and_non_contracts_are_an_error() {
    let w = world();
    let trusted = soroban_sdk::vec![&w.env, w.ana.clone()];
    assert_eq!(
        w.list.check(&w.token.address, &trusted),
        recall_list::Verdict::Safe
    );
    let account = Address::from_str(
        &w.env,
        "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
    );
    assert!(w.list.try_check(&account, &trusted).is_err());
    assert!(w
        .list
        .try_check(&Address::generate(&w.env), &trusted)
        .is_err());
}
