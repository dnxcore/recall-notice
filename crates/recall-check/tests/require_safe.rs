//! `require_safe` as another developer would use it, against a stand-in list.

use recall_check::{Notice, RecallList, Verdict};
use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, Address, BytesN, Env, Error, String, Vec,
};

mod list {
    use super::*;

    /// Says a target is recalled when it appears in the trusted list, so tests can steer it.
    #[contract]
    pub struct StandInList;

    #[contractimpl]
    impl RecallList for StandInList {
        fn check(env: Env, target: Address, trusted: Vec<Address>) -> Verdict {
            if !trusted.contains(&target) {
                return Verdict::Safe;
            }
            Verdict::Recalled(Notice {
                code_hash: BytesN::from_array(&env, &[0; 32]),
                reason: String::from_str(&env, "test"),
                filed_by: target,
                filed_at: 0,
                confirmed_by: None,
                lapses_at: None,
            })
        }
    }
}

mod app {
    use super::*;

    #[contract]
    pub struct App;

    #[contractimpl]
    impl App {
        pub fn run(env: Env, list: Address, target: Address, trusted: Vec<Address>) -> bool {
            recall_check::require_safe(&env, &list, &target, &trusted);
            true
        }
    }
}

#[test]
fn require_safe_passes_or_fails_the_transaction() {
    let env = Env::default();
    let list = env.register(list::StandInList, ());
    let app = app::AppClient::new(&env, &env.register(app::App, ()));
    let target = Address::generate(&env);

    assert!(app.run(&list, &target, &soroban_sdk::vec![&env]));
    let refused = app.try_run(&list, &target, &soroban_sdk::vec![&env, target.clone()]);
    assert_eq!(refused, Err(Ok(Error::from_contract_error(9001))));
}

#[test]
fn a_notice_is_live_until_it_lapses_and_counts_for_either_signer() {
    let env = Env::default();
    let [ana, ben, eve] = core::array::from_fn(|_| Address::generate(&env));
    let mut notice = Notice {
        code_hash: BytesN::from_array(&env, &[0; 32]),
        reason: String::from_str(&env, "test"),
        filed_by: ana.clone(),
        filed_at: 0,
        confirmed_by: None,
        lapses_at: Some(100),
    };
    assert!(notice.is_live(99));
    assert!(!notice.is_live(100));
    assert!(notice.is_signed_by_any(&soroban_sdk::vec![&env, ana.clone()]));
    assert!(!notice.is_signed_by_any(&soroban_sdk::vec![&env, ben.clone()]));

    notice.confirmed_by = Some(ben.clone());
    notice.lapses_at = None;
    assert!(notice.is_live(u64::MAX));
    assert!(notice.is_signed_by_any(&soroban_sdk::vec![&env, ben]));
    assert!(!notice.is_signed_by_any(&soroban_sdk::vec![&env, eve]));
}
