//! Readable decoding of a transaction the `rdk` module refused.
//!
//! [`qorechain::tx::decode_tx_error`] names the `sdk` codespace's codes and
//! falls back to a generic reason for a module's own. This adds the `rdk`
//! module's codes, copied from the chain's error registry, with what to do
//! about the ones a rollup operator meets.

/// One `rdk` codespace error: a stable kind, its message, and a hint where
/// there is one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RdkErrorInfo {
    /// A stable, machine-readable kind (e.g. `"rollup_not_found"`).
    pub kind: &'static str,
    /// The chain's message.
    pub message: &'static str,
    /// What to do about it, where there is something to say.
    pub hint: Option<&'static str>,
}

const fn info(
    kind: &'static str,
    message: &'static str,
    hint: Option<&'static str>,
) -> RdkErrorInfo {
    RdkErrorInfo {
        kind,
        message,
        hint,
    }
}

/// The `rdk` codespace's error `code`, as the chain registers it (2 to 54), or
/// `None` for a code it does not register.
pub fn rdk_error_info(code: u32) -> Option<RdkErrorInfo> {
    Some(match code {
        2 => info("rollup_not_found", "rollup not found", None),
        3 => info("rollup_already_exists", "rollup already exists", None),
        4 => info("rollup_not_active", "rollup not active", None),
        5 => info("max_rollups_reached", "maximum rollups reached", Some("every max_rollups slot is taken")),
        6 => info("insufficient_stake", "insufficient stake amount", Some("stake at least min_stake_for_rollup")),
        7 => info("unauthorized", "only the rollup creator can do this", None),
        8 => info("batch_not_found", "batch not found", None),
        9 => info("batch_exists", "a batch with this index already exists", None),
        10 => info("challenge_window_closed", "challenge window closed or not applicable", Some("a batch can be challenged only while its own window is open")),
        11 => info("invalid_proof", "invalid proof", None),
        12 => info("proof_required", "proof required for this settlement mode", None),
        13 => info("da_blob_too_large", "DA blob exceeds the maximum size", None),
        14 => info("da_blob_not_found", "DA blob not found", None),
        15 => info("celestia_unavailable", "Celestia data availability is not active", None),
        16 => info("invalid_settlement_mode", "invalid settlement mode", None),
        17 => info("invalid_sequencer_mode", "invalid sequencer mode", None),
        18 => info("invalid_proof_system", "invalid proof system", None),
        19 => info("based_sequencer_only", "based settlement requires a based sequencer", None),
        20 => info("challenge_bond_required", "a challenge bond is required", None),
        21 => info("verification_key_missing", "ZK verification key not configured for the rollup", Some("register one with MsgSetVerificationKey (chain v3.2.7+) before the rollup's first batch")),
        22 => info("stark_not_supported", "STARK verification is not available for this rollup", None),
        23 => info("proof_verify_failed", "ZK proof verification failed", None),
        24 => info("no_open_challenge", "no open challenge for this batch", None),
        25 => info("batch_not_challenged", "batch is not challenged", None),
        26 => info("data_unavailable", "no DA blob matches the batch's data hash", Some("post the data with MsgPostRollupData (chain v3.2.8+) and carry its SHA-256, or leave data_hash empty")),
        27 => info("batch_not_finalized", "withdrawals need a finalized batch", None),
        28 => info("withdrawal_already_done", "withdrawal already executed", None),
        29 => info("invalid_withdrawal_proof", "withdrawal proof does not match the batch's withdrawals root", Some("build it with withdrawalsTree, using the batch's own binding (v2 from chain v3.2.5)")),
        30 => info("invalid_rollup_id", "invalid rollup id", None),
        31 => info("anchor_refused", "the batch's signed state anchor was refused", Some("only the rollup creator's registered post-quantum key can sign the anchor")),
        32 => info("insufficient_escrow", "the rollup's escrow does not cover the withdrawal", None),
        33 => info("invalid_withdrawal", "malformed withdrawal message", None),
        34 => info("params_update_disabled", "rdk parameter updates are not enabled at this height", None),
        35 => info("invalid_params", "invalid rdk parameters", None),
        36 => info("settlement_pending", "the rollup has a batch that is not settled yet", Some("a rollup cannot be stopped, and cannot take more than 4096 waiting batches, while batches are unsettled")),
        37 => info("verification_key_disabled", "verification key registration is not enabled at this height", None),
        38 => info("invalid_verification_key", "invalid ZK verification key", None),
        39 => info("verification_key_locked", "the verification key can only be changed by governance after the first batch", None),
        40 => info("batch_limit_reached", "the rollup reached max_batches_per_block in this block", None),
        41 => info("rollup_data_disabled", "rollup data posting is not enabled at this height", None),
        42 => info("rollup_data_too_large", "rollup data exceeds the per-message limit", Some("see max_posted_data_bytes")),
        43 => info("rollup_data_block_full", "the rollup data limit for this block is reached", Some("retry in a later block")),
        44 => info("based_sequencing_disabled", "based sequencing is not enabled at this height", None),
        45 => info("based_sequencing_unsupported", "based sequencing is not available for this rollup", Some("zk (snark), based settlement and qledger-v1 optimistic rollups only")),
        46 => info("invalid_inbox_range", "the batch does not match the rollup inbox", Some("data_hash must be the inbox range commitment up to inbox_end; inbox_end must be 0 on a rollup that is not based")),
        47 => info("rollup_mode_disabled", "this rollup mode is not enabled at this height", None),
        48 => info("invalid_rollup_mode", "invalid rollup execution or privacy mode", Some("a new optimistic rollup needs execution_vm qledger-v1 and based sequencing; a private rollup must be zk with a Groth16 key")),
        49 => info("submitter_bond_required", "submitter bond required", Some("bond at least min_submitter_bond first")),
        50 => info("submitter_bond_locked", "the submitter bond is still locked", Some("a full challenge window must pass after the submitter's last batch")),
        51 => info("fraud_not_proven", "the fraud proof does not show the batch invalid", None),
        52 => info("stark_statement_unsupported", "this STARK verification key proves no rollup statement", Some("STARK settlement is paused; use a Groth16 (snark) key")),
        53 => info("invalid_envelope", "the post is not a valid envelope to the rollup's members", None),
        54 => info("deposit_pool_not_empty", "the rollup still holds user deposits", None),
        55 => info("post_not_tx_visible", "rollup data must be posted where the rollup's watchers read it", Some("send MsgPostRollupData as a top-level message of its own transaction, not inside authz or a group proposal")),
        56 => info("batch_rewards_disabled", "batch rewards are not enabled at this height", None),
        57 => info("invalid_batch_reward_commitment", "invalid batch reward commitment", Some("commit in an earlier block than the batch, at most 15 indexes ahead of the next batch, to batch_reward_commitment(chain_id, batch, committer)")),
        58 => info("batch_reward_not_claimable", "the batch reward cannot be claimed", Some("only the account that committed to the batch in an earlier block can claim, once, and not when submission already bound the payee")),
        70 => info("deposits_unresolved", "deposits made before the switch are not resolved", None),
        _ => return None,
    })
}

/// The `pqc` codespace codes a rollup operator meets when the kit registers
/// its post-quantum keys, or `None` for another code.
pub fn pqc_error_info(code: u32) -> Option<RdkErrorInfo> {
    Some(match code {
        8 => info("pqc_no_key", "this account has no post-quantum key yet, so it may send only its key registration", Some("register the key first (MsgRegisterPQCKeyV2 with a proof of possession); the kit does this before the first transaction when the key is not on chain")),
        20 => info("pqc_hybrid_required", "this account has a post-quantum key, so every transaction needs the hybrid signature", Some("sign hybrid with the registered key (give the client its post-quantum keypair)")),
        7 => info("pqc_key_already_registered", "this account already has a post-quantum key", Some("nothing to do when it is this key; otherwise sign with the registered key or rotate it")),
        230 => info("pqc_weak_key", "the post-quantum public key gives no post-quantum protection", Some("generate a new key pair with the SDK; this key cannot be registered")),
        231 => info("pqc_proof_of_possession", "the key registration has no valid proof of possession", Some("the registration must carry the key's own signature over its proof bytes for this chain id and account; the kit adds it, so update the kit and send the registration again once (a missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee)")),
        232 => info("pqc_key_reused", "this post-quantum key was used by this account before", Some("rotate to a key the account never held")),
        233 => info("pqc_last_algorithm", "no active post-quantum signature algorithm would remain", None),
        234 => info("pqc_maintenance_needs_hybrid", "key maintenance from an account with a key needs the hybrid signature", Some("sign the rotation or migration hybrid with the account's current key")),
        250 => info("kem_registry_disabled", "the KEM key registry is not enabled on this chain yet", None),
        251 => info("invalid_kem_key", "invalid KEM public key", Some("publish an ML-KEM-1024 encapsulation key (1568 bytes)")),
        252 => info("kem_key_not_found", "the recipient has no KEM key published", None),
        253 => info("kem_key_unchanged", "this KEM key is already published for this account", None),
        254 => info("kem_needs_signature_key", "publishing a KEM key needs a registered post-quantum signature key", Some("register the account's ML-DSA-87 key first")),
        _ => return None,
    })
}

fn sdk_simulate_error_info(code: u32) -> Option<RdkErrorInfo> {
    Some(match code {
        4 => info("unauthorized", "unauthorized", None),
        5 => info("insufficient_funds", "insufficient funds", None),
        11 => info("out_of_gas", "out of gas", None),
        13 => info(
            "insufficient_fee",
            "insufficient fee",
            Some("pay at least 0.1 uqor per unit of gas"),
        ),
        19 => info(
            "tx_in_mempool",
            "the transaction is already in the mempool",
            None,
        ),
        32 => info("wrong_sequence", "incorrect account sequence", None),
        _ => return None,
    })
}

/// rdk 9 when another challenger had the batch rejected first ("batch N is
/// rejected: batch already finalized").
const ALREADY_REJECTED: RdkErrorInfo = info(
    "batch_already_rejected",
    "the batch was already rejected by another challenger",
    Some("nothing to do: the fraud was caught; the challenge that won took the bond"),
);

fn is_rejected(text: &str) -> bool {
    // "\bis rejected\b"
    text.match_indices("is rejected").any(|(i, _)| {
        let before = text[..i].chars().next_back();
        let after = text[i + "is rejected".len()..].chars().next();
        !before.is_some_and(|c| c.is_alphanumeric() || c == '_')
            && !after.is_some_and(|c| c.is_alphanumeric() || c == '_')
    })
}

/// The chain's own text for each code this kit decodes, as it appears in a
/// refusal at fee simulation (which carries the text but no code):
/// `(codespace, code, text)`, in ascending code order per codespace.
pub const CHAIN_ERROR_TEXT: &[(&str, u32, &str)] = &[
    ("rdk", 2, "rollup not found"),
    ("rdk", 3, "rollup already exists"),
    ("rdk", 4, "rollup not active"),
    ("rdk", 5, "maximum rollups reached"),
    ("rdk", 6, "insufficient stake amount"),
    (
        "rdk",
        7,
        "unauthorized \u{2014} only creator can manage rollup",
    ),
    ("rdk", 8, "batch not found"),
    ("rdk", 9, "batch already finalized"),
    ("rdk", 10, "challenge window closed or not applicable"),
    ("rdk", 11, "invalid proof"),
    ("rdk", 12, "proof required for this settlement mode"),
    ("rdk", 13, "DA blob exceeds maximum size"),
    ("rdk", 14, "DA blob not found"),
    ("rdk", 15, "Celestia DA backend is stubbed in v1.3.0"),
    ("rdk", 16, "invalid settlement mode"),
    ("rdk", 17, "invalid sequencer mode"),
    ("rdk", 18, "invalid proof system"),
    ("rdk", 19, "based settlement requires based sequencer"),
    ("rdk", 20, "challenge bond is required"),
    ("rdk", 21, "ZK verification key not configured for rollup"),
    ("rdk", 22, "STARK proof verification is not yet supported"),
    ("rdk", 23, "ZK proof verification failed"),
    ("rdk", 24, "no open challenge for this batch"),
    ("rdk", 25, "batch is not in challenged state"),
    (
        "rdk",
        26,
        "batch data not available: no DA blob matches the data hash",
    ),
    (
        "rdk",
        27,
        "batch is not finalized: cross-layer withdrawals require a finalized batch",
    ),
    ("rdk", 28, "withdrawal already executed"),
    (
        "rdk",
        29,
        "withdrawal proof does not match the batch withdrawals root",
    ),
    ("rdk", 30, "invalid rollup id"),
    (
        "rdk",
        31,
        "the signed state anchor for this batch was refused",
    ),
    ("rdk", 32, "rollup escrow does not cover the withdrawal"),
    ("rdk", 33, "malformed withdrawal message"),
    (
        "rdk",
        34,
        "rdk parameter updates are not enabled at this height",
    ),
    ("rdk", 35, "invalid rdk parameters"),
    ("rdk", 36, "rollup has a batch that is not settled yet"),
    (
        "rdk",
        37,
        "rdk verification key registration is not enabled at this height",
    ),
    ("rdk", 38, "invalid ZK verification key"),
    (
        "rdk",
        39,
        "verification key can only be changed by governance after the first batch",
    ),
    (
        "rdk",
        40,
        "rollup reached max_batches_per_block in this block",
    ),
    (
        "rdk",
        41,
        "rollup data posting is not enabled at this height",
    ),
    ("rdk", 42, "rollup data exceeds the per-message limit"),
    ("rdk", 43, "rollup data limit for this block reached"),
    ("rdk", 44, "based sequencing is not enabled at this height"),
    (
        "rdk",
        45,
        "based sequencing is not available for this rollup",
    ),
    ("rdk", 46, "batch does not match the rollup inbox"),
    ("rdk", 47, "this rollup mode is not enabled at this height"),
    ("rdk", 48, "invalid rollup execution or privacy mode"),
    ("rdk", 49, "submitter bond required"),
    ("rdk", 50, "submitter bond is still locked"),
    ("rdk", 51, "fraud proof does not show the batch invalid"),
    (
        "rdk",
        52,
        "this STARK verification key proves no rollup statement",
    ),
    (
        "rdk",
        53,
        "post is not a valid envelope to the rollup's members",
    ),
    ("rdk", 54, "rollup still holds user deposits"),
    (
        "rdk",
        55,
        "rollup data must be posted where the rollup's watchers read it",
    ),
    ("rdk", 56, "batch rewards are not enabled at this height"),
    ("rdk", 57, "invalid batch reward commitment"),
    ("rdk", 58, "batch reward cannot be claimed"),
    (
        "rdk",
        70,
        "deposits made before the switch are not resolved",
    ),
    ("pqc", 7, "PQC account already registered"),
    (
        "pqc",
        230,
        "PQC public key gives no post-quantum protection",
    ),
    ("pqc", 8, "classical fallback not allowed"),
    ("pqc", 20, "hybrid PQC signature required"),
    ("pqc", 231, "PQC proof of possession does not verify"),
    ("pqc", 232, "PQC key was used by this account before"),
    ("pqc", 233, "no active PQC signature algorithm would remain"),
    (
        "pqc",
        234,
        "PQC key maintenance from a keyed account needs the hybrid signature",
    ),
    (
        "pqc",
        250,
        "the KEM key registry is not enabled on this chain yet",
    ),
    ("pqc", 251, "invalid KEM public key"),
    ("pqc", 252, "no KEM key published for this account"),
    (
        "pqc",
        253,
        "this KEM key is already published for this account",
    ),
    (
        "pqc",
        254,
        "publishing a KEM key needs a registered post-quantum signature key",
    ),
    ("sdk", 4, "unauthorized"),
    ("sdk", 5, "insufficient funds"),
    ("sdk", 11, "out of gas"),
    ("sdk", 13, "insufficient fee"),
    ("sdk", 19, "tx already in mempool"),
    ("sdk", 32, "incorrect account sequence"),
];

/// A refusal at fee simulation, decoded from its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedSimulateError {
    /// The registered code, 0 when the text names no code this kit knows.
    pub code: u32,
    /// `"rdk"`, `"pqc"` or `"sdk"`; empty when unknown.
    pub codespace: String,
    /// A stable kind (`"unknown"` when not decoded).
    pub kind: String,
    /// The readable message, with the case detail when there is one.
    pub message: String,
    /// What to do about it, where there is something to say.
    pub hint: Option<String>,
    /// What the chain said about this case, before the registered text.
    pub detail: String,
    /// The text as received.
    pub raw: String,
}

impl std::fmt::Display for DecodedSimulateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)?;
        if let Some(h) = &self.hint {
            write!(f, " ({h})")?;
        }
        if self.code != 0 {
            write!(
                f,
                " [{} {}; refused at fee simulation, nothing was sent]",
                self.codespace, self.code
            )?;
        }
        Ok(())
    }
}

impl std::error::Error for DecodedSimulateError {}

/// Decode a refusal at fee simulation. A simulation carries the chain's error
/// text but no code (`... message index: 0: <detail>: <registered text>
/// [file:line] ...`; without the message index, the text after the last
/// `desc = `), so the registered text is matched back to its code: the
/// longest known text the message ends with (before the bracketed source
/// location), else the longest known text anywhere in it.
pub fn decode_simulate_error(text: &str) -> DecodedSimulateError {
    let raw = text.to_string();
    let mut body: &str = text;
    if let Some(marker) = text.rfind("message index: ") {
        let rest = &text[marker + "message index: ".len()..];
        let digits = rest.chars().take_while(|c| c.is_ascii_digit()).count();
        if digits > 0 && rest[digits..].starts_with(": ") {
            body = &rest[digits + 2..];
        }
    } else if let Some(d) = text.rfind("desc = ") {
        body = &text[d + "desc = ".len()..];
    }
    if let Some(br) = body.find(" [") {
        body = &body[..br];
    }
    let head = body.trim();
    let mut best: Option<(&str, u32, &str, bool)> = None;
    for &(cs, code, t) in CHAIN_ERROR_TEXT {
        let ends = head.ends_with(t);
        if !ends && !head.contains(t) {
            continue;
        }
        let better = match best {
            None => true,
            Some((_, _, bt, bends)) => (ends && !bends) || (ends == bends && t.len() > bt.len()),
        };
        if better {
            best = Some((cs, code, t, ends));
        }
    }
    let Some((cs, code, t, ends)) = best else {
        return DecodedSimulateError {
            code: 0,
            codespace: String::new(),
            kind: "unknown".into(),
            message: if head.is_empty() {
                raw.clone()
            } else {
                head.to_string()
            },
            hint: None,
            detail: String::new(),
            raw,
        };
    };
    let detail = if ends {
        head[..head.len() - t.len()]
            .trim_end_matches(|c: char| c == ':' || c.is_whitespace())
            .to_string()
    } else {
        String::new()
    };
    let mut i = match cs {
        "rdk" => rdk_error_info(code),
        "pqc" => pqc_error_info(code),
        _ => sdk_simulate_error_info(code),
    }
    .expect("every listed text has an entry");
    if cs == "rdk" && code == 9 && is_rejected(head) {
        i = ALREADY_REJECTED;
    }
    DecodedSimulateError {
        code,
        codespace: cs.to_string(),
        kind: i.kind.to_string(),
        message: if detail.is_empty() {
            i.message.to_string()
        } else {
            format!("{}: {detail}", i.message)
        },
        hint: i.hint.map(str::to_string),
        detail,
        raw,
    }
}

/// A decoded refusal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedRdkTxError {
    /// The non-zero ABCI result code.
    pub code: u32,
    /// The codespace (`"rdk"`, `"sdk"`, ...).
    pub codespace: String,
    /// The stable kind for an `rdk` code; empty for other codespaces.
    pub kind: String,
    /// A readable message (with the hint appended for an `rdk` code that has
    /// one).
    pub message: String,
    /// What to do about it, for an `rdk` code that has a hint.
    pub hint: Option<String>,
    /// The chain's raw log.
    pub raw_log: String,
}

/// Decode a refusal: the `rdk` codespace by [`rdk_error_info`], every other
/// codespace (and an unknown `rdk` code) by the SDK's
/// [`qorechain::tx::decode_tx_error`]. `None` for code 0 (success).
pub fn decode_rdk_tx_error(code: u32, codespace: &str, raw_log: &str) -> Option<DecodedRdkTxError> {
    if code == 0 {
        return None;
    }
    if codespace == "rdk" || codespace == "pqc" {
        let mut found = if codespace == "rdk" {
            rdk_error_info(code)
        } else {
            pqc_error_info(code)
        };
        if codespace == "rdk" && code == 9 && is_rejected(raw_log) {
            found = Some(ALREADY_REJECTED);
        }
        if let Some(info) = found {
            return Some(DecodedRdkTxError {
                code,
                codespace: codespace.to_string(),
                kind: info.kind.to_string(),
                message: match info.hint {
                    Some(h) => format!("{} ({h})", info.message),
                    None => info.message.to_string(),
                },
                hint: info.hint.map(str::to_string),
                raw_log: raw_log.to_string(),
            });
        }
    }
    let sdk = qorechain::tx::decode_tx_error(code, codespace, raw_log)?;
    Some(DecodedRdkTxError {
        code: sdk.code,
        codespace: sdk.codespace,
        kind: String::new(),
        message: sdk.reason,
        hint: None,
        raw_log: sdk.raw_log,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn covers_every_registered_code() {
        for c in (2..=58).chain([70]) {
            assert!(rdk_error_info(c).is_some(), "code {c}");
        }
        assert!(rdk_error_info(1).is_none());
        assert!(rdk_error_info(59).is_none());
        for &(cs, code, _) in CHAIN_ERROR_TEXT {
            let found = match cs {
                "rdk" => rdk_error_info(code),
                "pqc" => pqc_error_info(code),
                _ => sdk_simulate_error_info(code),
            };
            assert!(found.is_some(), "{cs} {code}");
        }
    }
}
