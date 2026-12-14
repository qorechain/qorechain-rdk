//! Resend-after-halt guard. A broadcast whose outcome is unknown (timeout,
//! connection lost, 5xx) may still have reached the mempool and be included
//! once the chain resumes. Before resending, look the tx up by hash and check
//! whether the account sequence it was signed with has been used.

/// The outcome of [`check_before_resend`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResendStatus {
    /// The tx is on chain: do not resend.
    Included,
    /// The signed sequence was used by another tx: do not resend this one;
    /// rebuild with a fresh sequence if the action is still needed.
    SequenceUsed,
    /// Not found and the sequence is still free: resending is safe.
    SafeToResend,
    /// The sequence the tx was signed with is not known; look again later.
    Unknown,
}

impl ResendStatus {
    /// The wire-style name (`included`, `sequence_used`, ...).
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Included => "included",
            Self::SequenceUsed => "sequence_used",
            Self::SafeToResend => "safe_to_resend",
            Self::Unknown => "unknown",
        }
    }
}

/// The result of a resend check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResendCheck {
    /// What to do.
    pub status: ResendStatus,
    /// The tx hash checked (uppercase hex).
    pub tx_hash: String,
    /// The account's current sequence, when it was read.
    pub current_sequence: Option<u64>,
}

/// A broadcast whose outcome is unknown. Never resend blindly: call
/// [`crate::tx::RdkTxClient::check_before_resend`] first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BroadcastUncertainError {
    /// The signer address.
    pub address: String,
    /// sha256 of the signed tx bytes, uppercase hex.
    pub tx_hash: String,
    /// The account sequence the tx was signed with.
    pub signed_sequence: Option<u64>,
    /// What went wrong.
    pub cause: String,
}

impl std::fmt::Display for BroadcastUncertainError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the broadcast of tx {} has an unknown outcome ({}); it may still be included. Check it before resending (check_before_resend)",
            self.tx_hash, self.cause
        )
    }
}

impl std::error::Error for BroadcastUncertainError {}

/// sha256 of signed tx bytes, uppercase hex (the chain's tx hash).
pub fn tx_hash_of(tx_bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    hex::encode_upper(Sha256::digest(tx_bytes))
}

/// Decide whether a tx may be resent. `found` is whether the tx hash is on
/// chain; `current_sequence` is the account's sequence now (`None` when it
/// could not be read).
pub fn check_before_resend(
    tx_hash: &str,
    found: bool,
    current_sequence: Option<u64>,
    signed_sequence: Option<u64>,
) -> ResendCheck {
    let status = if found {
        ResendStatus::Included
    } else {
        match (signed_sequence, current_sequence) {
            (Some(s), Some(c)) if c > s => ResendStatus::SequenceUsed,
            (Some(_), Some(_)) => ResendStatus::SafeToResend,
            _ => ResendStatus::Unknown,
        }
    };
    ResendCheck {
        status,
        tx_hash: tx_hash.to_uppercase(),
        current_sequence,
    }
}
