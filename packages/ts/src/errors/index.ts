/**
 * Readable decoding of a transaction the `rdk` module refused.
 *
 * `decodeTxError` in `@qorechain/sdk` names the `sdk` codespace's codes and
 * falls back to the raw log for a module's own. This adds the `rdk` module's
 * codes, copied from the chain's error registry, with what to do about the
 * ones a rollup operator meets.
 */
import { decodeTxError, type DecodedTxError, type TxErrorInput } from "@qorechain/sdk";

/** One `rdk` codespace error: a stable kind, and a hint where there is one. */
interface RdkErrorInfo {
  kind: string;
  message: string;
  hint?: string;
}

/** The `rdk` codespace, code by code, as the chain registers it. */
export const RDK_ERRORS: Readonly<Record<number, RdkErrorInfo>> = {
  2: { kind: "rollup_not_found", message: "rollup not found" },
  3: { kind: "rollup_already_exists", message: "rollup already exists" },
  4: { kind: "rollup_not_active", message: "rollup not active" },
  5: { kind: "max_rollups_reached", message: "maximum rollups reached", hint: "every max_rollups slot is taken" },
  6: { kind: "insufficient_stake", message: "insufficient stake amount", hint: "stake at least min_stake_for_rollup" },
  7: { kind: "unauthorized", message: "only the rollup creator can do this" },
  8: { kind: "batch_not_found", message: "batch not found" },
  9: { kind: "batch_exists", message: "a batch with this index already exists" },
  10: {
    kind: "challenge_window_closed",
    message: "challenge window closed or not applicable",
    hint: "a batch can be challenged only while its own window is open",
  },
  11: { kind: "invalid_proof", message: "invalid proof" },
  12: { kind: "proof_required", message: "proof required for this settlement mode" },
  13: { kind: "da_blob_too_large", message: "DA blob exceeds the maximum size" },
  14: { kind: "da_blob_not_found", message: "DA blob not found" },
  15: { kind: "celestia_unavailable", message: "Celestia data availability is not active" },
  16: { kind: "invalid_settlement_mode", message: "invalid settlement mode" },
  17: { kind: "invalid_sequencer_mode", message: "invalid sequencer mode" },
  18: { kind: "invalid_proof_system", message: "invalid proof system" },
  19: { kind: "based_sequencer_only", message: "based settlement requires a based sequencer" },
  20: { kind: "challenge_bond_required", message: "a challenge bond is required" },
  21: {
    kind: "verification_key_missing",
    message: "ZK verification key not configured for the rollup",
    hint: "register one with MsgSetVerificationKey (chain v3.2.7+) before the rollup's first batch",
  },
  22: { kind: "stark_not_supported", message: "STARK verification is not available for this rollup" },
  23: { kind: "proof_verify_failed", message: "ZK proof verification failed" },
  24: { kind: "no_open_challenge", message: "no open challenge for this batch" },
  25: { kind: "batch_not_challenged", message: "batch is not challenged" },
  26: {
    kind: "data_unavailable",
    message: "no DA blob matches the batch's data hash",
    hint: "post the data with MsgPostRollupData (chain v3.2.8+) and carry its SHA-256, or leave data_hash empty",
  },
  27: { kind: "batch_not_finalized", message: "withdrawals need a finalized batch" },
  28: { kind: "withdrawal_already_done", message: "withdrawal already executed" },
  29: {
    kind: "invalid_withdrawal_proof",
    message: "withdrawal proof does not match the batch's withdrawals root",
    hint: "build it with withdrawalsTree, using the batch's own binding (v2 from chain v3.2.5)",
  },
  30: { kind: "invalid_rollup_id", message: "invalid rollup id" },
  31: {
    kind: "anchor_refused",
    message: "the batch's signed state anchor was refused",
    hint: "only the rollup creator's registered post-quantum key can sign the anchor",
  },
  32: { kind: "insufficient_escrow", message: "the rollup's escrow does not cover the withdrawal" },
  33: { kind: "invalid_withdrawal", message: "malformed withdrawal message" },
  34: { kind: "params_update_disabled", message: "rdk parameter updates are not enabled at this height" },
  35: { kind: "invalid_params", message: "invalid rdk parameters" },
  36: {
    kind: "settlement_pending",
    message: "the rollup has a batch that is not settled yet",
    hint: "a rollup cannot be stopped, and cannot take more than 4096 waiting batches, while batches are unsettled",
  },
  37: { kind: "verification_key_disabled", message: "verification key registration is not enabled at this height" },
  38: { kind: "invalid_verification_key", message: "invalid ZK verification key" },
  39: {
    kind: "verification_key_locked",
    message: "the verification key can only be changed by governance after the first batch",
  },
  40: { kind: "batch_limit_reached", message: "the rollup reached max_batches_per_block in this block" },
  41: { kind: "rollup_data_disabled", message: "rollup data posting is not enabled at this height" },
  42: { kind: "rollup_data_too_large", message: "rollup data exceeds the per-message limit", hint: "see max_posted_data_bytes" },
  43: { kind: "rollup_data_block_full", message: "the rollup data limit for this block is reached", hint: "retry in a later block" },
  44: { kind: "based_sequencing_disabled", message: "based sequencing is not enabled at this height" },
  45: {
    kind: "based_sequencing_unsupported",
    message: "based sequencing is not available for this rollup",
    hint: "zk (snark), based settlement and qledger-v1 optimistic rollups only",
  },
  46: {
    kind: "invalid_inbox_range",
    message: "the batch does not match the rollup inbox",
    hint: "data_hash must be the inbox range commitment up to inbox_end; inbox_end must be 0 on a rollup that is not based",
  },
  47: { kind: "rollup_mode_disabled", message: "this rollup mode is not enabled at this height" },
  48: {
    kind: "invalid_rollup_mode",
    message: "invalid rollup execution or privacy mode",
    hint: "a new optimistic rollup needs execution_vm qledger-v1 and based sequencing; a private rollup must be zk with a Groth16 key",
  },
  49: { kind: "submitter_bond_required", message: "submitter bond required", hint: "bond at least min_submitter_bond first" },
  50: {
    kind: "submitter_bond_locked",
    message: "the submitter bond is still locked",
    hint: "a full challenge window must pass after the submitter's last batch",
  },
  51: { kind: "fraud_not_proven", message: "the fraud proof does not show the batch invalid" },
  52: {
    kind: "stark_statement_unsupported",
    message: "this STARK verification key proves no rollup statement",
    hint: "STARK settlement is paused; use a Groth16 (snark) key",
  },
  53: { kind: "invalid_envelope", message: "the post is not a valid envelope to the rollup's members" },
  54: { kind: "deposit_pool_not_empty", message: "the rollup still holds user deposits" },
  55: {
    kind: "post_not_tx_visible",
    message: "rollup data must be posted where the rollup's watchers read it",
    hint: "send MsgPostRollupData as a top-level message of its own transaction, not inside authz or a group proposal",
  },
  56: { kind: "batch_rewards_disabled", message: "batch rewards are not enabled at this height" },
  57: {
    kind: "invalid_batch_reward_commitment",
    message: "invalid batch reward commitment",
    hint: "commit in an earlier block than the batch, at most 15 indexes ahead of the next batch, to batchRewardCommitment(chainId, batch, committer)",
  },
  58: {
    kind: "batch_reward_not_claimable",
    message: "the batch reward cannot be claimed",
    hint: "only the account that committed to the batch in an earlier block can claim, once, and not when submission already bound the payee",
  },
  70: { kind: "deposits_unresolved", message: "deposits made before the switch are not resolved" },
};

/**
 * The `pqc` codespace codes a rollup operator meets when the kit registers
 * its post-quantum keys, with what to do about each.
 */
export const PQC_ERRORS: Readonly<Record<number, RdkErrorInfo>> = {
  8: { kind: "pqc_no_key", message: "this account has no post-quantum key yet, so it may send only its key registration", hint: "register the key first (MsgRegisterPQCKeyV2 with a proof of possession); the kit does this before the first transaction when the key is not on chain" },
  20: { kind: "pqc_hybrid_required", message: "this account has a post-quantum key, so every transaction needs the hybrid signature", hint: "sign hybrid with the registered key (give the client its post-quantum keypair)" },
  7: {
    kind: "pqc_key_already_registered",
    message: "this account already has a post-quantum key",
    hint: "nothing to do when it is this key; otherwise sign with the registered key or rotate it",
  },
  230: {
    kind: "pqc_weak_key",
    message: "the post-quantum public key gives no post-quantum protection",
    hint: "generate a new key pair with the SDK; this key cannot be registered",
  },
  231: {
    kind: "pqc_proof_of_possession",
    message: "the key registration has no valid proof of possession",
    hint: "the registration must carry the key's own signature over its proof bytes for this chain id and account; the kit adds it, so update the kit and send the registration again once (a missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee)",
  },
  232: {
    kind: "pqc_key_reused",
    message: "this post-quantum key was used by this account before",
    hint: "rotate to a key the account never held",
  },
  233: { kind: "pqc_last_algorithm", message: "no active post-quantum signature algorithm would remain" },
  234: {
    kind: "pqc_maintenance_needs_hybrid",
    message: "key maintenance from an account with a key needs the hybrid signature",
    hint: "sign the rotation or migration hybrid with the account's current key",
  },
  250: { kind: "kem_registry_disabled", message: "the KEM key registry is not enabled on this chain yet" },
  251: { kind: "invalid_kem_key", message: "invalid KEM public key", hint: "publish an ML-KEM-1024 encapsulation key (1568 bytes)" },
  252: { kind: "kem_key_not_found", message: "the recipient has no KEM key published" },
  253: { kind: "kem_key_unchanged", message: "this KEM key is already published for this account" },
  254: {
    kind: "kem_needs_signature_key",
    message: "publishing a KEM key needs a registered post-quantum signature key",
    hint: "register the account's ML-DSA-87 key first",
  },
};

/**
 * The chain's own text for each code this kit decodes, as it appears in a
 * refusal at fee simulation (which carries the text but no code).
 */
export const CHAIN_ERROR_TEXT: Readonly<Record<string, Readonly<Record<number, string>>>> = {
  rdk: {
    2: "rollup not found",
    3: "rollup already exists",
    4: "rollup not active",
    5: "maximum rollups reached",
    6: "insufficient stake amount",
    7: "unauthorized \u2014 only creator can manage rollup",
    8: "batch not found",
    9: "batch already finalized",
    10: "challenge window closed or not applicable",
    11: "invalid proof",
    12: "proof required for this settlement mode",
    13: "DA blob exceeds maximum size",
    14: "DA blob not found",
    15: "Celestia DA backend is stubbed in v1.3.0",
    16: "invalid settlement mode",
    17: "invalid sequencer mode",
    18: "invalid proof system",
    19: "based settlement requires based sequencer",
    20: "challenge bond is required",
    21: "ZK verification key not configured for rollup",
    22: "STARK proof verification is not yet supported",
    23: "ZK proof verification failed",
    24: "no open challenge for this batch",
    25: "batch is not in challenged state",
    26: "batch data not available: no DA blob matches the data hash",
    27: "batch is not finalized: cross-layer withdrawals require a finalized batch",
    28: "withdrawal already executed",
    29: "withdrawal proof does not match the batch withdrawals root",
    30: "invalid rollup id",
    31: "the signed state anchor for this batch was refused",
    32: "rollup escrow does not cover the withdrawal",
    33: "malformed withdrawal message",
    34: "rdk parameter updates are not enabled at this height",
    35: "invalid rdk parameters",
    36: "rollup has a batch that is not settled yet",
    37: "rdk verification key registration is not enabled at this height",
    38: "invalid ZK verification key",
    39: "verification key can only be changed by governance after the first batch",
    40: "rollup reached max_batches_per_block in this block",
    41: "rollup data posting is not enabled at this height",
    42: "rollup data exceeds the per-message limit",
    43: "rollup data limit for this block reached",
    44: "based sequencing is not enabled at this height",
    45: "based sequencing is not available for this rollup",
    46: "batch does not match the rollup inbox",
    47: "this rollup mode is not enabled at this height",
    48: "invalid rollup execution or privacy mode",
    49: "submitter bond required",
    50: "submitter bond is still locked",
    51: "fraud proof does not show the batch invalid",
    52: "this STARK verification key proves no rollup statement",
    53: "post is not a valid envelope to the rollup's members",
    54: "rollup still holds user deposits",
    55: "rollup data must be posted where the rollup's watchers read it",
    56: "batch rewards are not enabled at this height",
    57: "invalid batch reward commitment",
    58: "batch reward cannot be claimed",
    70: "deposits made before the switch are not resolved",
  },
  pqc: {
    7: "PQC account already registered",
    8: "classical fallback not allowed",
    20: "hybrid PQC signature required",
    230: "PQC public key gives no post-quantum protection",
    231: "PQC proof of possession does not verify",
    232: "PQC key was used by this account before",
    233: "no active PQC signature algorithm would remain",
    234: "PQC key maintenance from a keyed account needs the hybrid signature",
    250: "the KEM key registry is not enabled on this chain yet",
    251: "invalid KEM public key",
    252: "no KEM key published for this account",
    253: "this KEM key is already published for this account",
    254: "publishing a KEM key needs a registered post-quantum signature key",
  },
  sdk: {
    4: "unauthorized",
    5: "insufficient funds",
    11: "out of gas",
    13: "insufficient fee",
    19: "tx already in mempool",
    32: "incorrect account sequence",
  },
};

/**
 * A batch challenged after another challenger already had it rejected: the
 * chain answers "batch N is rejected: batch already finalized" (rdk 9).
 */
const ALREADY_REJECTED: RdkErrorInfo = {
  kind: "batch_already_rejected",
  message: "the batch was already rejected by another challenger",
  hint: "nothing to do: the fraud was caught; the challenge that won took the bond",
};

/** {@link decodeTxError}, plus the `rdk` and `pqc` codespaces. */
export function decodeRdkTxError(input: TxErrorInput): DecodedTxError & { hint?: string } {
  if (input.codespace === "rdk" || input.codespace === "pqc") {
    let info = (input.codespace === "rdk" ? RDK_ERRORS : PQC_ERRORS)[input.code];
    if (input.codespace === "rdk" && input.code === 9 && /\bis rejected\b/.test(input.rawLog ?? "")) info = ALREADY_REJECTED;
    if (info) {
      return {
        code: input.code,
        codespace: input.codespace,
        kind: info.kind,
        message: info.hint ? `${info.message} (${info.hint})` : info.message,
        hint: info.hint,
        rawLog: input.rawLog,
      };
    }
  }
  return decodeTxError(input);
}

/** A refusal at fee simulation, decoded from its text. */
export interface DecodedSimulateError {
  /** The registered code, or 0 when the text names no code this kit knows. */
  code: number;
  /** "rdk", "pqc" or "sdk"; "" when unknown. */
  codespace: string;
  kind: string;
  /** The readable message, with the hint when there is one. */
  message: string;
  hint?: string;
  /** What the chain said about this case, before the registered text (e.g. "batch index 400 outside the commitment window 1..16"). */
  detail: string;
  /** The text as received. */
  raw: string;
}

/** The SDK codes a fee simulation commonly refuses with, by kind. */
const SDK_SIMULATE_ERRORS: Readonly<Record<number, RdkErrorInfo>> = {
  4: { kind: "unauthorized", message: "unauthorized" },
  5: { kind: "insufficient_funds", message: "insufficient funds" },
  11: { kind: "out_of_gas", message: "out of gas" },
  13: { kind: "insufficient_fee", message: "insufficient fee", hint: "pay at least 0.1 uqor per unit of gas" },
  19: { kind: "tx_in_mempool", message: "the transaction is already in the mempool" },
  32: { kind: "wrong_sequence", message: "incorrect account sequence" },
};

/**
 * Decode a refusal at fee simulation. A simulation carries the chain's error
 * text but no ABCI code ("... message index: 0: <detail>: <registered text>
 * [file:line] ..."; without the message index, the text after the last
 * "desc = "), so the registered text is matched back to its code: the
 * longest known text the message ends with (before the bracketed source
 * location), else the longest known text anywhere in it.
 */
export function decodeSimulateError(text: string): DecodedSimulateError {
  const raw = String(text ?? "");
  const marker = raw.lastIndexOf("message index: ");
  let body = raw;
  if (marker >= 0) {
    const m = /^message index: \d+: /.exec(raw.slice(marker));
    if (m) body = raw.slice(marker + m[0].length);
  } else {
    const desc = raw.lastIndexOf("desc = ");
    if (desc >= 0) body = raw.slice(desc + "desc = ".length);
  }
  const bracket = body.indexOf(" [");
  const head = (bracket >= 0 ? body.slice(0, bracket) : body).trim();
  let best: { codespace: string; code: number; text: string; ends: boolean } | undefined;
  for (const codespace of ["rdk", "pqc", "sdk"]) {
    for (const [code, t] of Object.entries(CHAIN_ERROR_TEXT[codespace])) {
      const ends = head.endsWith(t);
      if (!ends && !head.includes(t)) continue;
      const better =
        !best || (ends && !best.ends) || (ends === best.ends && t.length > best.text.length);
      if (better) best = { codespace, code: Number(code), text: t, ends };
    }
  }
  if (!best) return { code: 0, codespace: "", kind: "unknown", message: head || raw, detail: "", raw };
  const detail = best.ends ? head.slice(0, head.length - best.text.length).replace(/[:\s]+$/, "") : "";
  const table = best.codespace === "rdk" ? RDK_ERRORS : best.codespace === "pqc" ? PQC_ERRORS : SDK_SIMULATE_ERRORS;
  let info = table[best.code];
  if (best.codespace === "rdk" && best.code === 9 && /\bis rejected\b/.test(head)) info = ALREADY_REJECTED;
  return {
    code: best.code,
    codespace: best.codespace,
    kind: info.kind,
    message: detail ? `${info.message}: ${detail}` : info.message,
    hint: info.hint,
    detail,
    raw,
  };
}
