//! A publisher that ships vaults behind a shared executable tag (CAP-85, Protocol 28): moving the
//! tag changes the code of every vault deployed from it, without any of their addresses changing.
//! It is here to show that a recall follows the code, not the address.
#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, Address, BytesN, ContractExecutable,
    ContractExecutableRef, Env, String,
};

#[contracttype]
enum Key {
    Publisher,
}

#[contract]
pub struct Release;

#[contractimpl]
impl Release {
    pub fn __constructor(env: Env, publisher: Address) {
        env.storage().instance().set(&Key::Publisher, &publisher);
        keep_instance(&env);
    }

    /// Point `tag` at uploaded code. Every contract behind the tag runs it from its next call.
    pub fn publish(env: Env, tag: String, code_hash: BytesN<32>) {
        require_publisher(&env);
        env.executable_refs().set(&tag, &code_hash);
        let max = env.storage().max_ttl();
        env.executable_refs()
            .extend_ttl(&tag, max.saturating_sub(17_280), max);
        keep_instance(&env);
    }

    /// The code `tag` points at now.
    pub fn version(env: Env, tag: String) -> Option<BytesN<32>> {
        env.executable_refs().get(&tag)
    }

    /// Deploy a vault for `token` that takes its code from `tag`.
    pub fn deploy(env: Env, tag: String, salt: BytesN<32>, token: Address) -> Address {
        require_publisher(&env);
        keep_instance(&env);
        let executable = ContractExecutable::ExternalRef(ContractExecutableRef {
            owner: env.current_contract_address(),
            tag,
        });
        env.deployer()
            .with_current_contract(salt)
            .deploy_contract(executable, (token,))
    }
}

fn require_publisher(env: &Env) {
    // Set by the constructor, so always present.
    let publisher: Address = env.storage().instance().get(&Key::Publisher).unwrap();
    publisher.require_auth();
}

fn keep_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(17_280), max);
}
