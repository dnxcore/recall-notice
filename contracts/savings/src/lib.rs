//! The demo app: a savings app that deposits into vaults it did not write. Before each deposit it
//! asks the recall list about the vault. A refusal is returned, not raised, so it lands on chain
//! as a successful transaction with an event anyone can inspect.
#![no_std]

use recall_check::{Notice, Verdict};
use soroban_sdk::{contract, contractevent, contractimpl, contracttype, Address, BytesN, Env, Vec};
use vault_core::VaultClient;

#[contracttype]
#[derive(Clone)]
enum Key {
    Owner,
    RecallList,
    Reporters,
}

/// What happened to a deposit.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
#[allow(clippy::large_enum_variant)]
pub enum Outcome {
    /// The saver's balance in the vault afterwards.
    Deposited(i128),
    /// Nothing moved.
    Refused(Notice),
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub vault: Address,
    #[topic]
    pub saver: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Refused {
    #[topic]
    pub vault: Address,
    #[topic]
    pub saver: Address,
    pub amount: i128,
    pub code_hash: BytesN<32>,
    pub filed_by: Address,
    pub confirmed_by: Option<Address>,
}

#[contract]
pub struct Savings;

#[contractimpl]
impl Savings {
    pub fn __constructor(env: Env, owner: Address, recall_list: Address, reporters: Vec<Address>) {
        env.storage().instance().set(&Key::Owner, &owner);
        env.storage().instance().set(&Key::RecallList, &recall_list);
        env.storage().instance().set(&Key::Reporters, &reporters);
        keep_instance(&env);
    }

    /// The app's owner chooses whose recalls the app obeys.
    pub fn set_reporters(env: Env, reporters: Vec<Address>) {
        let owner: Address = get(&env, &Key::Owner);
        owner.require_auth();
        env.storage().instance().set(&Key::Reporters, &reporters);
        keep_instance(&env);
    }

    pub fn reporters(env: Env) -> Vec<Address> {
        get(&env, &Key::Reporters)
    }

    pub fn recall_list(env: Env) -> Address {
        get(&env, &Key::RecallList)
    }

    pub fn deposit(env: Env, saver: Address, vault: Address, amount: i128) -> Outcome {
        saver.require_auth();
        // The one line an app adds. It runs in the same transaction as the call below.
        let verdict = recall_check::check(
            &env,
            &get(&env, &Key::RecallList),
            &vault,
            &get(&env, &Key::Reporters),
        );
        match verdict {
            Verdict::Recalled(notice) => {
                Refused {
                    vault,
                    saver,
                    amount,
                    code_hash: notice.code_hash.clone(),
                    filed_by: notice.filed_by.clone(),
                    confirmed_by: notice.confirmed_by.clone(),
                }
                .publish(&env);
                Outcome::Refused(notice)
            }
            Verdict::Safe => {
                let balance = VaultClient::new(&env, &vault).deposit(&saver, &amount);
                Deposited {
                    vault,
                    saver,
                    amount,
                }
                .publish(&env);
                Outcome::Deposited(balance)
            }
        }
    }
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key) -> T {
    // Every key is set by the constructor.
    env.storage().instance().get(key).unwrap()
}

fn keep_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(17_280), max);
}
