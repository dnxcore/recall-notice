//! The recall list: recalls of contract code, keyed by code hash.
//!
//! - Reporters are admitted by the list's curator. Only they can file or confirm.
//! - Filing locks a bond. A recall lapses after the list's window (24 hours unless the list was
//!   deployed with another) unless a second reporter confirms it, which returns the bond.
//! - A lapsed bond stays in this contract. No function can move it, for the curator or anyone.
//! - The curator has no say in what any app refuses: each app names the reporters it listens to.
#![no_std]

use recall_check::{Notice, RecallList as RecallListApi, Verdict};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, BytesN, Env, Executable, String, Vec,
};

/// How long an unconfirmed recall counts, unless the constructor is given another window.
pub const DEFAULT_WINDOW: u64 = 24 * 60 * 60;
/// Longest reason a recall can carry, in bytes.
pub const MAX_REASON: u32 = 200;
/// Entries are topped up at most once a day (in ledgers of about 5 seconds).
const DAY_IN_LEDGERS: u32 = 17_280;

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    /// Admits and removes reporters.
    pub curator: Address,
    pub bond_token: Address,
    pub bond: i128,
    /// Seconds an unconfirmed recall counts.
    pub window: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum Key {
    Config,
    Reporter(Address),
    /// The latest recall of a code hash.
    Recall(BytesN<32>),
    /// This reporter has filed this hash before, and may not file it again.
    Filed(BytesN<32>, Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The window and the bond must both be more than zero.
    BadConfig = 1,
    NotAReporter = 2,
    /// A live recall of this code already exists. Confirm it instead.
    AlreadyRecalled = 3,
    /// You filed this code once already. Another reporter has to file it.
    AlreadyFiledByYou = 4,
    NoRecall = 5,
    /// The window passed. The bond is forfeited.
    Lapsed = 6,
    AlreadyConfirmed = 7,
    CannotConfirmOwn = 8,
    ReasonTooLong = 9,
    /// The address to check is not a contract on this network.
    NotAContract = 10,
}

#[contractevent]
pub struct ReporterAdded {
    #[topic]
    pub reporter: Address,
}

#[contractevent]
pub struct ReporterRemoved {
    #[topic]
    pub reporter: Address,
}

#[contractevent]
pub struct Filed {
    #[topic]
    pub code_hash: BytesN<32>,
    #[topic]
    pub reporter: Address,
    pub reason: String,
    pub lapses_at: u64,
    pub bond: i128,
}

#[contractevent]
pub struct Confirmed {
    #[topic]
    pub code_hash: BytesN<32>,
    #[topic]
    pub reporter: Address,
    pub filed_by: Address,
    pub bond_returned: i128,
}

#[contract]
pub struct RecallList;

#[contractimpl]
impl RecallList {
    /// `window` is in seconds. Leave it out for the real rule: 24 hours.
    pub fn __constructor(
        env: Env,
        curator: Address,
        bond_token: Address,
        bond: i128,
        window: Option<u64>,
    ) {
        let window = window.unwrap_or(DEFAULT_WINDOW);
        if window == 0 || bond <= 0 {
            panic_with_error!(&env, Error::BadConfig);
        }
        let config = Config {
            curator,
            bond_token,
            bond,
            window,
        };
        env.storage().instance().set(&Key::Config, &config);
        keep_instance(&env);
    }

    pub fn add_reporter(env: Env, reporter: Address) {
        config(&env).curator.require_auth();
        let key = Key::Reporter(reporter.clone());
        env.storage().persistent().set(&key, &true);
        keep(&env, &key);
        keep_instance(&env);
        ReporterAdded { reporter }.publish(&env);
    }

    /// Stops new filings and confirmations by `reporter`. Recalls already signed stay as they are.
    pub fn remove_reporter(env: Env, reporter: Address) {
        config(&env).curator.require_auth();
        env.storage()
            .persistent()
            .remove(&Key::Reporter(reporter.clone()));
        keep_instance(&env);
        ReporterRemoved { reporter }.publish(&env);
    }

    /// Recall the code with this hash. Locks the bond from `reporter`.
    pub fn file(env: Env, reporter: Address, code_hash: BytesN<32>, reason: String) -> Notice {
        reporter.require_auth();
        let config = config(&env);
        require_reporter(&env, &reporter);
        if reason.len() > MAX_REASON {
            panic_with_error!(&env, Error::ReasonTooLong);
        }
        let now = env.ledger().timestamp();
        let key = Key::Recall(code_hash.clone());
        let previous: Option<Notice> = env.storage().persistent().get(&key);
        if previous.is_some_and(|notice| notice.is_live(now)) {
            panic_with_error!(&env, Error::AlreadyRecalled);
        }
        let filed = Key::Filed(code_hash.clone(), reporter.clone());
        if env.storage().persistent().has(&filed) {
            panic_with_error!(&env, Error::AlreadyFiledByYou);
        }

        TokenClient::new(&env, &config.bond_token).transfer(
            &reporter,
            env.current_contract_address(),
            &config.bond,
        );

        let lapses_at = now.saturating_add(config.window);
        let notice = Notice {
            code_hash: code_hash.clone(),
            reason: reason.clone(),
            filed_by: reporter.clone(),
            filed_at: now,
            confirmed_by: None,
            lapses_at: Some(lapses_at),
        };
        env.storage().persistent().set(&key, &notice);
        env.storage().persistent().set(&filed, &true);
        keep(&env, &key);
        keep(&env, &filed);
        keep_instance(&env);
        Filed {
            code_hash,
            reporter,
            reason,
            lapses_at,
            bond: config.bond,
        }
        .publish(&env);
        notice
    }

    /// Second signature on a live recall. It then stays for good and the filer's bond goes back.
    pub fn confirm(env: Env, reporter: Address, code_hash: BytesN<32>) -> Notice {
        reporter.require_auth();
        let config = config(&env);
        require_reporter(&env, &reporter);
        let key = Key::Recall(code_hash.clone());
        let Some(mut notice) = env.storage().persistent().get::<_, Notice>(&key) else {
            panic_with_error!(&env, Error::NoRecall);
        };
        if notice.confirmed_by.is_some() {
            panic_with_error!(&env, Error::AlreadyConfirmed);
        }
        if !notice.is_live(env.ledger().timestamp()) {
            panic_with_error!(&env, Error::Lapsed);
        }
        if notice.filed_by == reporter {
            panic_with_error!(&env, Error::CannotConfirmOwn);
        }

        notice.confirmed_by = Some(reporter.clone());
        notice.lapses_at = None;
        env.storage().persistent().set(&key, &notice);
        keep(&env, &key);
        keep_instance(&env);
        TokenClient::new(&env, &config.bond_token).transfer(
            &env.current_contract_address(),
            &notice.filed_by,
            &config.bond,
        );
        Confirmed {
            code_hash,
            reporter,
            filed_by: notice.filed_by.clone(),
            bond_returned: config.bond,
        }
        .publish(&env);
        notice
    }

    /// The latest recall of this code, live or lapsed.
    pub fn recall(env: Env, code_hash: BytesN<32>) -> Option<Notice> {
        env.storage().persistent().get(&Key::Recall(code_hash))
    }

    /// The code hash `target` runs right now. `None` for the built-in token contract.
    pub fn code_of(env: Env, target: Address) -> Option<BytesN<32>> {
        code_hash(&env, &target)
    }

    pub fn is_reporter(env: Env, reporter: Address) -> bool {
        env.storage().persistent().has(&Key::Reporter(reporter))
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }
}

#[contractimpl]
impl RecallListApi for RecallList {
    /// The one call an app makes before using `target`. Recalled means: the code `target` runs
    /// now has a live recall that at least one reporter in `trusted` filed or confirmed.
    fn check(env: Env, target: Address, trusted: Vec<Address>) -> Verdict {
        let Some(code_hash) = code_hash(&env, &target) else {
            return Verdict::Safe;
        };
        let notice: Option<Notice> = env.storage().persistent().get(&Key::Recall(code_hash));
        match notice {
            Some(notice)
                if notice.is_live(env.ledger().timestamp())
                    && notice.is_signed_by_any(&trusted) =>
            {
                Verdict::Recalled(notice)
            }
            _ => Verdict::Safe,
        }
    }
}

/// `Address::executable` follows a shared executable tag to the hash in force now.
fn code_hash(env: &Env, target: &Address) -> Option<BytesN<32>> {
    match target.executable() {
        Some(Executable::Wasm(hash)) => Some(hash),
        // The built-in token contract has no Wasm that could be recalled.
        Some(Executable::StellarAsset) => None,
        Some(Executable::Account) | None => panic_with_error!(env, Error::NotAContract),
    }
}

fn config(env: &Env) -> Config {
    // Set by the constructor, so always present.
    env.storage().instance().get(&Key::Config).unwrap()
}

fn require_reporter(env: &Env, reporter: &Address) {
    let key = Key::Reporter(reporter.clone());
    if !env.storage().persistent().has(&key) {
        panic_with_error!(env, Error::NotAReporter);
    }
    keep(env, &key);
}

/// Keep an entry alive for as long as the network allows.
fn keep(env: &Env, key: &Key) {
    let max = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(key, max.saturating_sub(DAY_IN_LEDGERS), max);
}

/// The same for this contract's own instance and code.
fn keep_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(DAY_IN_LEDGERS), max);
}

#[cfg(test)]
mod test;
