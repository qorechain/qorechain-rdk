package io.github.qorechain.rdk.errors;

import io.github.qorechain.tx.TxError;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Readable decoding of a transaction the {@code rdk} module refused.
 *
 * <p>{@link TxError#decode} in the QoreChain SDK names the {@code sdk} codespace's codes and falls
 * back to the raw log for a module's own. This adds the {@code rdk} module's codes, copied from the
 * chain's error registry, with what to do about the ones a rollup operator meets.
 */
public final class RdkErrors {
    private RdkErrors() {}

    /** One {@code rdk} codespace error: a stable kind, and a hint where there is one. */
    public static final class RdkErrorInfo {
        public final String kind;
        public final String message;
        /** What to do about it, or {@code null}. */
        public final String hint;

        RdkErrorInfo(String kind, String message, String hint) {
            this.kind = kind;
            this.message = message;
            this.hint = hint;
        }
    }

    /** The {@code rdk} codespace, code by code, as the chain registers it. */
    public static final Map<Integer, RdkErrorInfo> RDK_ERRORS;

    private static void put(Map<Integer, RdkErrorInfo> m, int code, String kind, String message, String hint) {
        m.put(code, new RdkErrorInfo(kind, message, hint));
    }

    static {
        Map<Integer, RdkErrorInfo> m = new LinkedHashMap<>();
        put(m, 2, "rollup_not_found", "rollup not found", null);
        put(m, 3, "rollup_already_exists", "rollup already exists", null);
        put(m, 4, "rollup_not_active", "rollup not active", null);
        put(m, 5, "max_rollups_reached", "maximum rollups reached", "every max_rollups slot is taken");
        put(m, 6, "insufficient_stake", "insufficient stake amount", "stake at least min_stake_for_rollup");
        put(m, 7, "unauthorized", "only the rollup creator can do this", null);
        put(m, 8, "batch_not_found", "batch not found", null);
        put(m, 9, "batch_exists", "a batch with this index already exists", null);
        put(m, 10, "challenge_window_closed", "challenge window closed or not applicable", "a batch can be challenged only while its own window is open");
        put(m, 11, "invalid_proof", "invalid proof", null);
        put(m, 12, "proof_required", "proof required for this settlement mode", null);
        put(m, 13, "da_blob_too_large", "DA blob exceeds the maximum size", null);
        put(m, 14, "da_blob_not_found", "DA blob not found", null);
        put(m, 15, "celestia_unavailable", "Celestia data availability is not active", null);
        put(m, 16, "invalid_settlement_mode", "invalid settlement mode", null);
        put(m, 17, "invalid_sequencer_mode", "invalid sequencer mode", null);
        put(m, 18, "invalid_proof_system", "invalid proof system", null);
        put(m, 19, "based_sequencer_only", "based settlement requires a based sequencer", null);
        put(m, 20, "challenge_bond_required", "a challenge bond is required", null);
        put(m, 21, "verification_key_missing", "ZK verification key not configured for the rollup", "register one with MsgSetVerificationKey (chain v3.2.7+) before the rollup's first batch");
        put(m, 22, "stark_not_supported", "STARK verification is not available for this rollup", null);
        put(m, 23, "proof_verify_failed", "ZK proof verification failed", null);
        put(m, 24, "no_open_challenge", "no open challenge for this batch", null);
        put(m, 25, "batch_not_challenged", "batch is not challenged", null);
        put(m, 26, "data_unavailable", "no DA blob matches the batch's data hash", "post the data with MsgPostRollupData (chain v3.2.8+) and carry its SHA-256, or leave data_hash empty");
        put(m, 27, "batch_not_finalized", "withdrawals need a finalized batch", null);
        put(m, 28, "withdrawal_already_done", "withdrawal already executed", null);
        put(m, 29, "invalid_withdrawal_proof", "withdrawal proof does not match the batch's withdrawals root", "build it with withdrawalsTree, using the batch's own binding (v2 from chain v3.2.5)");
        put(m, 30, "invalid_rollup_id", "invalid rollup id", null);
        put(m, 31, "anchor_refused", "the batch's signed state anchor was refused", "only the rollup creator's registered post-quantum key can sign the anchor");
        put(m, 32, "insufficient_escrow", "the rollup's escrow does not cover the withdrawal", null);
        put(m, 33, "invalid_withdrawal", "malformed withdrawal message", null);
        put(m, 34, "params_update_disabled", "rdk parameter updates are not enabled at this height", null);
        put(m, 35, "invalid_params", "invalid rdk parameters", null);
        put(m, 36, "settlement_pending", "the rollup has a batch that is not settled yet", "a rollup cannot be stopped, and cannot take more than 4096 waiting batches, while batches are unsettled");
        put(m, 37, "verification_key_disabled", "verification key registration is not enabled at this height", null);
        put(m, 38, "invalid_verification_key", "invalid ZK verification key", null);
        put(m, 39, "verification_key_locked", "the verification key can only be changed by governance after the first batch", null);
        put(m, 40, "batch_limit_reached", "the rollup reached max_batches_per_block in this block", null);
        put(m, 41, "rollup_data_disabled", "rollup data posting is not enabled at this height", null);
        put(m, 42, "rollup_data_too_large", "rollup data exceeds the per-message limit", "see max_posted_data_bytes");
        put(m, 43, "rollup_data_block_full", "the rollup data limit for this block is reached", "retry in a later block");
        put(m, 44, "based_sequencing_disabled", "based sequencing is not enabled at this height", null);
        put(m, 45, "based_sequencing_unsupported", "based sequencing is not available for this rollup", "zk (snark), based settlement and qledger-v1 optimistic rollups only");
        put(m, 46, "invalid_inbox_range", "the batch does not match the rollup inbox", "data_hash must be the inbox range commitment up to inbox_end; inbox_end must be 0 on a rollup that is not based");
        put(m, 47, "rollup_mode_disabled", "this rollup mode is not enabled at this height", null);
        put(m, 48, "invalid_rollup_mode", "invalid rollup execution or privacy mode", "a new optimistic rollup needs execution_vm qledger-v1 and based sequencing; a private rollup must be zk with a Groth16 key");
        put(m, 49, "submitter_bond_required", "submitter bond required", "bond at least min_submitter_bond first");
        put(m, 50, "submitter_bond_locked", "the submitter bond is still locked", "a full challenge window must pass after the submitter's last batch");
        put(m, 51, "fraud_not_proven", "the fraud proof does not show the batch invalid", null);
        put(m, 52, "stark_statement_unsupported", "this STARK verification key proves no rollup statement", "STARK settlement is paused; use a Groth16 (snark) key");
        put(m, 53, "invalid_envelope", "the post is not a valid envelope to the rollup's members", null);
        put(m, 54, "deposit_pool_not_empty", "the rollup still holds user deposits", null);
        put(m, 55, "post_not_tx_visible", "rollup data must be posted where the rollup's watchers read it", "send MsgPostRollupData as a top-level message of its own transaction, not inside authz or a group proposal");
        put(m, 56, "batch_rewards_disabled", "batch rewards are not enabled at this height", null);
        put(m, 57, "invalid_batch_reward_commitment", "invalid batch reward commitment", "commit in an earlier block than the batch, at most 15 indexes ahead of the next batch, to BatchRewards.commitment(chainId, batch, committer)");
        put(m, 58, "batch_reward_not_claimable", "the batch reward cannot be claimed", "only the account that committed to the batch in an earlier block can claim, once, and not when submission already bound the payee");
        put(m, 70, "deposits_unresolved", "deposits made before the switch are not resolved", null);
        RDK_ERRORS = Collections.unmodifiableMap(m);
    }

    /** The {@code pqc} codespace's refusals this kit names (chain v3.3.0 adds 230-234). */
    public static final Map<Integer, RdkErrorInfo> PQC_ERRORS;

    static {
        Map<Integer, RdkErrorInfo> m = new LinkedHashMap<>();
        put(m, 8, "pqc_no_key", "this account has no post-quantum key yet, so it may send only its key registration", "register the key first (MsgRegisterPQCKeyV2 with a proof of possession); the kit does this before the first transaction when the key is not on chain");
        put(m, 20, "pqc_hybrid_required", "this account has a post-quantum key, so every transaction needs the hybrid signature", "sign hybrid with the registered key (give the client its post-quantum keypair)");
        put(m, 7, "pqc_key_already_registered", "this account already has a post-quantum key", "nothing to do when it is this key; otherwise sign with the registered key or rotate it");
        put(m, 230, "pqc_weak_key", "the post-quantum public key gives no post-quantum protection", "generate a new key pair with the SDK; this key cannot be registered");
        put(m, 231, "pqc_proof_of_possession", "the key registration has no valid proof of possession", "the registration must carry the key's own signature over its proof bytes for this chain id and account; the kit adds it, so update the kit and send the registration again once (a missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee)");
        put(m, 232, "pqc_key_reused", "this post-quantum key was used by this account before", "rotate to a key the account never held");
        put(m, 233, "pqc_last_algorithm", "no active post-quantum signature algorithm would remain", null);
        put(m, 234, "pqc_maintenance_needs_hybrid", "key maintenance from an account with a key needs the hybrid signature", "sign the rotation or migration hybrid with the account's current key");
        put(m, 250, "kem_registry_disabled", "the KEM key registry is not enabled on this chain yet", null);
        put(m, 251, "invalid_kem_key", "invalid KEM public key", "publish an ML-KEM-1024 encapsulation key (1568 bytes)");
        put(m, 252, "kem_key_not_found", "the recipient has no KEM key published", null);
        put(m, 253, "kem_key_unchanged", "this KEM key is already published for this account", null);
        put(m, 254, "kem_needs_signature_key", "publishing a KEM key needs a registered post-quantum signature key", "register the account's ML-DSA-87 key first");
        PQC_ERRORS = Collections.unmodifiableMap(m);
    }

    private static final Map<Integer, RdkErrorInfo> SDK_SIMULATE_ERRORS;

    static {
        Map<Integer, RdkErrorInfo> m = new LinkedHashMap<>();
        put(m, 4, "unauthorized", "unauthorized", null);
        put(m, 5, "insufficient_funds", "insufficient funds", null);
        put(m, 11, "out_of_gas", "out of gas", null);
        put(m, 13, "insufficient_fee", "insufficient fee", "pay at least 0.1 uqor per unit of gas");
        put(m, 19, "tx_in_mempool", "the transaction is already in the mempool", null);
        put(m, 32, "wrong_sequence", "incorrect account sequence", null);
        SDK_SIMULATE_ERRORS = Collections.unmodifiableMap(m);
    }

    /** rdk 9 when another challenger had the batch rejected first ("batch N is rejected: ..."). */
    private static final RdkErrorInfo ALREADY_REJECTED = new RdkErrorInfo(
            "batch_already_rejected",
            "the batch was already rejected by another challenger",
            "nothing to do: the fraud was caught; the challenge that won took the bond");

    private static final Pattern IS_REJECTED = Pattern.compile("\\bis rejected\\b");
    private static final Pattern MESSAGE_INDEX = Pattern.compile("^message index: \\d+: ");

    /** The texts the chain registers its errors with, by codespace and code (what a simulate refusal carries). */
    public static final Map<String, Map<Integer, String>> CHAIN_ERROR_TEXT;

    private static Map<Integer, String> texts(Object... kv) {
        Map<Integer, String> m = new TreeMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put((Integer) kv[i], (String) kv[i + 1]);
        }
        return Collections.unmodifiableMap(m);
    }

    static {
        Map<String, Map<Integer, String>> m = new LinkedHashMap<>();
        m.put("rdk", texts(
                2, "rollup not found", 3, "rollup already exists", 4, "rollup not active", 5, "maximum rollups reached",
                6, "insufficient stake amount", 7, "unauthorized \u2014 only creator can manage rollup", 8, "batch not found",
                9, "batch already finalized", 10, "challenge window closed or not applicable", 11, "invalid proof",
                12, "proof required for this settlement mode", 13, "DA blob exceeds maximum size", 14, "DA blob not found",
                15, "Celestia DA backend is stubbed in v1.3.0", 16, "invalid settlement mode", 17, "invalid sequencer mode",
                18, "invalid proof system", 19, "based settlement requires based sequencer", 20, "challenge bond is required",
                21, "ZK verification key not configured for rollup", 22, "STARK proof verification is not yet supported",
                23, "ZK proof verification failed", 24, "no open challenge for this batch", 25, "batch is not in challenged state",
                26, "batch data not available: no DA blob matches the data hash",
                27, "batch is not finalized: cross-layer withdrawals require a finalized batch",
                28, "withdrawal already executed", 29, "withdrawal proof does not match the batch withdrawals root",
                30, "invalid rollup id", 31, "the signed state anchor for this batch was refused",
                32, "rollup escrow does not cover the withdrawal", 33, "malformed withdrawal message",
                34, "rdk parameter updates are not enabled at this height", 35, "invalid rdk parameters",
                36, "rollup has a batch that is not settled yet", 37, "rdk verification key registration is not enabled at this height",
                38, "invalid ZK verification key", 39, "verification key can only be changed by governance after the first batch",
                40, "rollup reached max_batches_per_block in this block", 41, "rollup data posting is not enabled at this height",
                42, "rollup data exceeds the per-message limit", 43, "rollup data limit for this block reached",
                44, "based sequencing is not enabled at this height", 45, "based sequencing is not available for this rollup",
                46, "batch does not match the rollup inbox", 47, "this rollup mode is not enabled at this height",
                48, "invalid rollup execution or privacy mode", 49, "submitter bond required", 50, "submitter bond is still locked",
                51, "fraud proof does not show the batch invalid", 52, "this STARK verification key proves no rollup statement",
                53, "post is not a valid envelope to the rollup's members", 54, "rollup still holds user deposits",
                55, "rollup data must be posted where the rollup's watchers read it", 56, "batch rewards are not enabled at this height",
                57, "invalid batch reward commitment", 58, "batch reward cannot be claimed",
                70, "deposits made before the switch are not resolved"));
        m.put("pqc", texts(
                7, "PQC account already registered", 8, "classical fallback not allowed", 20, "hybrid PQC signature required", 230, "PQC public key gives no post-quantum protection",
                231, "PQC proof of possession does not verify", 232, "PQC key was used by this account before",
                233, "no active PQC signature algorithm would remain", 234, "PQC key maintenance from a keyed account needs the hybrid signature",
                250, "the KEM key registry is not enabled on this chain yet", 251, "invalid KEM public key",
                252, "no KEM key published for this account", 253, "this KEM key is already published for this account",
                254, "publishing a KEM key needs a registered post-quantum signature key"));
        m.put("sdk", texts(
                4, "unauthorized", 5, "insufficient funds", 11, "out of gas", 13, "insufficient fee",
                19, "tx already in mempool", 32, "incorrect account sequence"));
        CHAIN_ERROR_TEXT = Collections.unmodifiableMap(m);
    }

    /** A refusal at fee simulation, decoded to the code it names. Nothing was sent and no fee was taken. */
    public static final class DecodedSimulateError extends RuntimeException {
        private static final long serialVersionUID = 1L;
        /** The registered code, 0 when the text names no code this kit knows. */
        public final int code;
        /** {@code rdk}, {@code pqc} or {@code sdk}; empty when unknown. */
        public final String codespace;
        /** A stable kind ({@code unknown} when not decoded). */
        public final String kind;
        /** What to do about it, or {@code null}. */
        public final String hint;
        /** What the chain said about this case, before the registered text. */
        public final String detail;
        /** The text as received. */
        public final String raw;

        DecodedSimulateError(int code, String codespace, String kind, String message, String hint, String detail, String raw) {
            super(message);
            this.code = code;
            this.codespace = codespace;
            this.kind = kind;
            this.hint = hint;
            this.detail = detail;
            this.raw = raw;
        }
    }

    /**
     * Decode the text of a refused fee simulation (an "rpc error ... message index: N: ..." string)
     * to the code it names, by the texts the chain registers its errors with.
     */
    public static DecodedSimulateError decodeSimulateError(String text) {
        String raw = text == null ? "" : text;
        String body = raw;
        int marker = raw.lastIndexOf("message index: ");
        if (marker >= 0) {
            Matcher mi = MESSAGE_INDEX.matcher(raw.substring(marker));
            if (mi.find()) {
                body = raw.substring(marker + mi.end());
            }
        } else {
            int d = raw.lastIndexOf("desc = ");
            if (d >= 0) {
                body = raw.substring(d + "desc = ".length());
            }
        }
        int br = body.indexOf(" [");
        if (br >= 0) {
            body = body.substring(0, br);
        }
        String head = body.trim();
        boolean found = false;
        String bestCs = "";
        int bestCode = 0;
        String bestText = "";
        boolean bestEnds = false;
        for (String cs : new String[] {"rdk", "pqc", "sdk"}) {
            for (Map.Entry<Integer, String> e : CHAIN_ERROR_TEXT.get(cs).entrySet()) {
                String t = e.getValue();
                boolean ends = head.endsWith(t);
                if (!ends && !head.contains(t)) {
                    continue;
                }
                boolean better = !found || (ends && !bestEnds) || (ends == bestEnds && t.length() > bestText.length());
                if (better) {
                    found = true;
                    bestCs = cs;
                    bestCode = e.getKey();
                    bestText = t;
                    bestEnds = ends;
                }
            }
        }
        if (!found) {
            return new DecodedSimulateError(0, "", "unknown", head.isEmpty() ? raw : head, null, "", raw);
        }
        String detail = "";
        if (bestEnds) {
            detail = head.substring(0, head.length() - bestText.length()).replaceAll("[:\\s]+$", "");
        }
        RdkErrorInfo info;
        if ("rdk".equals(bestCs)) {
            info = bestCode == 9 && IS_REJECTED.matcher(head).find() ? ALREADY_REJECTED : RDK_ERRORS.get(bestCode);
        } else if ("pqc".equals(bestCs)) {
            info = PQC_ERRORS.get(bestCode);
        } else {
            info = SDK_SIMULATE_ERRORS.get(bestCode);
        }
        String msg = detail.isEmpty() ? info.message : info.message + ": " + detail;
        return new DecodedSimulateError(bestCode, bestCs, info.kind, msg, info.hint, detail, raw);
    }

    /** A decoded transaction refusal. */
    public static final class DecodedTxError {
        public final int code;
        public final String codespace;
        /** A stable name for the refusal, e.g. {@code invalid_rollup_mode}. */
        public final String kind;
        /** A readable message (with the hint, when there is one). */
        public final String message;
        /** What to do about it, or {@code null}. */
        public final String hint;
        public final String rawLog;

        DecodedTxError(int code, String codespace, String kind, String message, String hint, String rawLog) {
            this.code = code;
            this.codespace = codespace;
            this.kind = kind;
            this.message = message;
            this.hint = hint;
            this.rawLog = rawLog;
        }
    }

    /**
     * Decode a refused transaction's {@code code}, {@code codespace} and raw log: the {@code rdk}
     * codespace from {@link #RDK_ERRORS}, everything else through the SDK's {@link TxError#decode}.
     */
    public static DecodedTxError decodeRdkTxError(int code, String codespace, String rawLog) {
        if ("rdk".equals(codespace) || "pqc".equals(codespace)) {
            RdkErrorInfo info = ("pqc".equals(codespace) ? PQC_ERRORS : RDK_ERRORS).get(code);
            if ("rdk".equals(codespace) && code == 9 && rawLog != null && IS_REJECTED.matcher(rawLog).find()) {
                info = ALREADY_REJECTED;
            }
            if (info != null) {
                String message = info.hint == null ? info.message : info.message + " (" + info.hint + ")";
                return new DecodedTxError(code, codespace, info.kind, message, info.hint, rawLog);
            }
        }
        TxError.QoreTxException e = TxError.decode(code, codespace, rawLog, null);
        return new DecodedTxError(code, codespace, e.kind, e.getMessage(), null, rawLog);
    }
}
