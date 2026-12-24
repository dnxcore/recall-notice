//! Ask a recall list about a contract just before you use it.
//!
//! ```ignore
//! use recall_check::Verdict;
//!
//! match recall_check::check(&env, &recall_list, &vault, &reporters) {
//!     Verdict::Safe => { /* call the vault */ }
//!     Verdict::Recalled(notice) => { /* refuse, and say why */ }
//! }
//! ```
//!
//! The list reads the target's live code hash, so this is also right for a contract whose code
//! comes from a Protocol 28 shared tag (CAP-85). The check and your own call run in the same
//! transaction, so the code cannot change in between.
#![no_std]

use soroban_sdk::{
    contractclient, contracterror, contracttype, panic_with_error, Address, BytesN, Env, String,
    Vec,
};

/// One recall of one piece of code.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Notice {
    /// SHA-256 of the recalled Wasm. Every contract running this code is affected.
    pub code_hash: BytesN<32>,
    /// What is wrong, in the reporter's words.
    pub reason: String,
    pub filed_by: Address,
    /// Ledger time of filing, in seconds.
    pub filed_at: u64,
    pub confirmed_by: Option<Address>,
    /// When an unconfirmed recall stops counting. `None` once a second reporter has confirmed it.
    pub lapses_at: Option<u64>,
}

impl Notice {
    /// Still in force at ledger time `now`.
    pub fn is_live(&self, now: u64) -> bool {
        self.lapses_at.is_none_or(|lapses_at| now < lapses_at)
    }

    /// Signed by at least one reporter in `trusted`.
    pub fn is_signed_by_any(&self, trusted: &Vec<Address>) -> bool {
        trusted.contains(&self.filed_by)
            || self
                .confirmed_by
                .as_ref()
                .is_some_and(|confirmer| trusted.contains(confirmer))
    }
}

/// The answer to a check.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
// Contract types cannot be boxed, and `Safe` carries nothing by design.
#[allow(clippy::large_enum_variant)]
pub enum Verdict {
    /// No live recall from a reporter you listen to.
    Safe,
    Recalled(Notice),
}

/// The part of a recall list that apps call.
#[contractclient(name = "RecallListClient")]
pub trait RecallList {
    fn check(env: Env, target: Address, trusted: Vec<Address>) -> Verdict;
}

/// Errors raised inside your contract by [`require_safe`].
#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum CheckError {
    /// The target's code is recalled. Numbered high to stay clear of your own error codes.
    Recalled = 9001,
}

/// Is `target` safe to use, according to the reporters in `trusted`?
///
/// Fails closed: if the list cannot answer, your transaction fails.
pub fn check(env: &Env, list: &Address, target: &Address, trusted: &Vec<Address>) -> Verdict {
    RecallListClient::new(env, list).check(target, trusted)
}

/// Like [`check`], but stops the whole transaction if the target is recalled.
///
/// Use [`check`] instead if you want the refusal to show up on chain: a failed transaction
/// publishes no events.
pub fn require_safe(env: &Env, list: &Address, target: &Address, trusted: &Vec<Address>) {
    if check(env, list, target, trusted) != Verdict::Safe {
        panic_with_error!(env, CheckError::Recalled);
    }
}
