//! The bookkeeping shared by the demo vaults. `vault-broken` and `vault-fixed` differ by one line:
//! whether `withdraw` asks the owner to sign.
#![no_std]

use soroban_sdk::{
    contractclient, contracterror, contracttype, panic_with_error, token::TokenClient, Address, Env,
};

/// What the savings app calls.
#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn deposit(env: Env, from: Address, amount: i128) -> i128;
    fn balance(env: Env, owner: Address) -> i128;
}

#[contracttype]
pub enum Key {
    Token,
    Balance(Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    NotEnough = 2,
}

pub fn init(env: &Env, token: &Address) {
    env.storage().instance().set(&Key::Token, token);
    keep_instance(env);
}

pub fn deposit(env: &Env, from: Address, amount: i128) -> i128 {
    from.require_auth();
    require_positive(env, amount);
    token(env).transfer(&from, env.current_contract_address(), &amount);
    set_balance(env, &from, balance(env, &from) + amount)
}

/// Pays `amount` of `owner`'s balance to `to`. Checks nobody's signature: the caller must.
pub fn take(env: &Env, owner: Address, to: Address, amount: i128) -> i128 {
    require_positive(env, amount);
    let held = balance(env, &owner);
    if held < amount {
        panic_with_error!(env, Error::NotEnough);
    }
    let left = set_balance(env, &owner, held - amount);
    token(env).transfer(&env.current_contract_address(), &to, &amount);
    left
}

pub fn balance(env: &Env, owner: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&Key::Balance(owner.clone()))
        .unwrap_or(0)
}

fn set_balance(env: &Env, owner: &Address, amount: i128) -> i128 {
    let key = Key::Balance(owner.clone());
    env.storage().persistent().set(&key, &amount);
    let max = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(&key, max.saturating_sub(17_280), max);
    keep_instance(env);
    amount
}

fn require_positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::BadAmount);
    }
}

fn token(env: &Env) -> TokenClient<'_> {
    // Set by the constructor, so always present.
    TokenClient::new(env, &env.storage().instance().get(&Key::Token).unwrap())
}

fn keep_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(17_280), max);
}
