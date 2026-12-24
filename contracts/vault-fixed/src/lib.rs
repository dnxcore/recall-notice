//! The repaired vault: the same code as `vault-broken` plus the owner's signature on `withdraw`.
#![no_std]

use soroban_sdk::{contract, contractimpl, Address, Env};

#[contract]
pub struct FixedVault;

#[contractimpl]
impl FixedVault {
    pub fn __constructor(env: Env, token: Address) {
        vault_core::init(&env, &token);
    }

    pub fn deposit(env: Env, from: Address, amount: i128) -> i128 {
        vault_core::deposit(&env, from, amount)
    }

    pub fn withdraw(env: Env, owner: Address, to: Address, amount: i128) -> i128 {
        owner.require_auth();
        vault_core::take(&env, owner, to, amount)
    }

    pub fn balance(env: Env, owner: Address) -> i128 {
        vault_core::balance(&env, &owner)
    }
}
