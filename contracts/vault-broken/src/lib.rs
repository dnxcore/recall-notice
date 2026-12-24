//! A vault with a deliberate bug, written for this demo: `withdraw` never asks the owner to sign,
//! so anyone can send anyone's savings to themselves. Never use it for real funds.
#![no_std]

use soroban_sdk::{contract, contractimpl, Address, Env};

#[contract]
pub struct BrokenVault;

#[contractimpl]
impl BrokenVault {
    pub fn __constructor(env: Env, token: Address) {
        vault_core::init(&env, &token);
    }

    pub fn deposit(env: Env, from: Address, amount: i128) -> i128 {
        vault_core::deposit(&env, from, amount)
    }

    pub fn withdraw(env: Env, owner: Address, to: Address, amount: i128) -> i128 {
        // THE BUG: `owner.require_auth();` belongs here.
        vault_core::take(&env, owner, to, amount)
    }

    pub fn balance(env: Env, owner: Address) -> i128 {
        vault_core::balance(&env, &owner)
    }
}
