use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Event,
};

const BOND: i128 = 100_0000000;
const START: u64 = 1_800_000_000;

struct Setup<'a> {
    env: Env,
    list: RecallListClient<'a>,
    token: TokenClient<'a>,
    ana: Address,
    ben: Address,
}

fn setup<'a>(window: Option<u64>) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let curator = Address::generate(&env);
    let id = env.register(RecallList, (curator, asset.address(), BOND, window));
    let list = RecallListClient::new(&env, &id);
    let ana = Address::generate(&env);
    let ben = Address::generate(&env);
    for reporter in [&ana, &ben] {
        StellarAssetClient::new(&env, &asset.address()).mint(reporter, &(BOND * 10));
        list.add_reporter(reporter);
    }
    Setup {
        token: TokenClient::new(&env, &asset.address()),
        env,
        list,
        ana,
        ben,
    }
}

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn reason(env: &Env) -> String {
    String::from_str(env, "withdraw does not check the owner")
}

fn at(env: &Env, seconds_after_start: u64) {
    env.ledger().set_timestamp(START + seconds_after_start);
}

#[test]
fn the_default_window_is_24_hours() {
    let s = setup(None);
    assert_eq!(s.list.config().window, 86_400);

    let code = hash(&s.env, 1);
    let notice = s.list.file(&s.ana, &code, &reason(&s.env));
    assert_eq!(notice.lapses_at, Some(START + 86_400));

    at(&s.env, 86_399);
    assert!(s
        .list
        .recall(&code)
        .unwrap()
        .is_live(s.env.ledger().timestamp()));
    at(&s.env, 86_400);
    assert!(!s
        .list
        .recall(&code)
        .unwrap()
        .is_live(s.env.ledger().timestamp()));
    assert_eq!(
        s.list.try_confirm(&s.ben, &code),
        Err(Ok(Error::Lapsed.into()))
    );
}

#[test]
fn a_second_signature_in_the_last_second_keeps_the_recall_and_returns_the_bond() {
    let s = setup(None);
    let code = hash(&s.env, 1);
    s.list.file(&s.ana, &code, &reason(&s.env));
    assert_eq!(s.token.balance(&s.ana), BOND * 9);
    assert_eq!(s.token.balance(&s.list.address), BOND);

    at(&s.env, 86_399);
    let notice = s.list.confirm(&s.ben, &code);
    assert_eq!(notice.confirmed_by, Some(s.ben.clone()));
    assert_eq!(notice.lapses_at, None);
    assert_eq!(s.token.balance(&s.ana), BOND * 10);
    assert_eq!(s.token.balance(&s.list.address), 0);
    // The confirmer locks and earns nothing.
    assert_eq!(s.token.balance(&s.ben), BOND * 10);

    at(&s.env, 365 * 86_400);
    assert!(s
        .list
        .recall(&code)
        .unwrap()
        .is_live(s.env.ledger().timestamp()));
}

#[test]
fn a_lapse_costs_the_filer_the_bond_and_frees_the_code_for_others() {
    let s = setup(Some(60));
    let code = hash(&s.env, 1);
    s.list.file(&s.ana, &code, &reason(&s.env));
    at(&s.env, 60);

    // Ana cannot keep an app stopped by filing the same code again.
    assert_eq!(
        s.list.try_file(&s.ana, &code, &reason(&s.env)),
        Err(Ok(Error::AlreadyFiledByYou.into()))
    );
    // Ben can file it, and Ana can then confirm.
    s.list.file(&s.ben, &code, &reason(&s.env));
    s.list.confirm(&s.ana, &code);

    assert_eq!(s.token.balance(&s.ana), BOND * 9);
    assert_eq!(s.token.balance(&s.ben), BOND * 10);
    // Ana's forfeited bond is all the list holds, and nothing can move it.
    assert_eq!(s.token.balance(&s.list.address), BOND);
}

#[test]
fn only_admitted_reporters_can_file_or_confirm() {
    let s = setup(None);
    let code = hash(&s.env, 1);
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.list.try_file(&stranger, &code, &reason(&s.env)),
        Err(Ok(Error::NotAReporter.into()))
    );
    s.list.file(&s.ana, &code, &reason(&s.env));
    assert_eq!(
        s.list.try_confirm(&stranger, &code),
        Err(Ok(Error::NotAReporter.into()))
    );

    s.list.remove_reporter(&s.ben);
    assert!(!s.list.is_reporter(&s.ben));
    assert_eq!(
        s.list.try_confirm(&s.ben, &code),
        Err(Ok(Error::NotAReporter.into()))
    );
    assert!(s.list.recall(&code).is_some());
}

#[test]
fn a_reporter_cannot_confirm_their_own_recall_or_one_twice() {
    let s = setup(None);
    let code = hash(&s.env, 1);
    assert_eq!(
        s.list.try_confirm(&s.ben, &code),
        Err(Ok(Error::NoRecall.into()))
    );
    s.list.file(&s.ana, &code, &reason(&s.env));
    assert_eq!(
        s.list.try_confirm(&s.ana, &code),
        Err(Ok(Error::CannotConfirmOwn.into()))
    );
    assert_eq!(
        s.list.try_file(&s.ben, &code, &reason(&s.env)),
        Err(Ok(Error::AlreadyRecalled.into()))
    );
    s.list.confirm(&s.ben, &code);
    assert_eq!(
        s.list.try_confirm(&s.ben, &code),
        Err(Ok(Error::AlreadyConfirmed.into()))
    );
}

#[test]
fn a_reason_has_a_length_limit() {
    let s = setup(None);
    let long = String::from_bytes(&s.env, &[b'a'; MAX_REASON as usize + 1]);
    assert_eq!(
        s.list.try_file(&s.ana, &hash(&s.env, 1), &long),
        Err(Ok(Error::ReasonTooLong.into()))
    );
}

#[test]
fn filing_needs_the_reporters_own_signature() {
    let s = setup(None);
    s.env.set_auths(&[]);
    assert!(s
        .list
        .try_file(&s.ana, &hash(&s.env, 1), &reason(&s.env))
        .is_err());
    assert!(s.list.try_add_reporter(&Address::generate(&s.env)).is_err());
}

#[test]
fn filing_publishes_an_event_and_keeps_entries_alive_for_120_days() {
    let s = setup(None);
    let code = hash(&s.env, 1);
    s.list.file(&s.ana, &code, &reason(&s.env));
    let filed = Filed {
        code_hash: code.clone(),
        reporter: s.ana.clone(),
        reason: reason(&s.env),
        lapses_at: START + DEFAULT_WINDOW,
        bond: BOND,
    };
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.list.address),
        [filed.to_xdr(&s.env, &s.list.address)]
    );

    use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
    s.env.as_contract(&s.list.address, || {
        let days_120 = 120 * DAY_IN_LEDGERS;
        assert!(
            s.env
                .storage()
                .persistent()
                .get_ttl(&Key::Recall(code.clone()))
                >= days_120
        );
        assert!(s.env.storage().instance().get_ttl() >= days_120);
    });
}
