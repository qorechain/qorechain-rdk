package rdk

import (
	"regexp"
	"sort"
	"strings"

	sdktx "github.com/qorechain/qorechain-sdk/packages/go/qorechain/tx"
)

// Readable decoding of a transaction the rdk module refused. The QoreChain
// SDK's DecodeTxError names the sdk codespace's codes; this adds the rdk
// module's own, as the chain registers them, with what to do about the ones a
// rollup operator meets.

// RdkErrorInfo is one rdk codespace error: a stable kind, its message, and a
// hint where there is one.
type RdkErrorInfo struct {
	Kind    string
	Message string
	Hint    string
}

// RdkErrors is the rdk codespace, code by code.
var RdkErrors = map[uint32]RdkErrorInfo{
	2:  {Kind: "rollup_not_found", Message: "rollup not found"},
	3:  {Kind: "rollup_already_exists", Message: "rollup already exists"},
	4:  {Kind: "rollup_not_active", Message: "rollup not active"},
	5:  {Kind: "max_rollups_reached", Message: "maximum rollups reached", Hint: "every max_rollups slot is taken"},
	6:  {Kind: "insufficient_stake", Message: "insufficient stake amount", Hint: "stake at least min_stake_for_rollup"},
	7:  {Kind: "unauthorized", Message: "only the rollup creator can do this"},
	8:  {Kind: "batch_not_found", Message: "batch not found"},
	9:  {Kind: "batch_exists", Message: "a batch with this index already exists"},
	10: {Kind: "challenge_window_closed", Message: "challenge window closed or not applicable", Hint: "a batch can be challenged only while its own window is open"},
	11: {Kind: "invalid_proof", Message: "invalid proof"},
	12: {Kind: "proof_required", Message: "proof required for this settlement mode"},
	13: {Kind: "da_blob_too_large", Message: "DA blob exceeds the maximum size"},
	14: {Kind: "da_blob_not_found", Message: "DA blob not found"},
	15: {Kind: "celestia_unavailable", Message: "Celestia data availability is not active"},
	16: {Kind: "invalid_settlement_mode", Message: "invalid settlement mode"},
	17: {Kind: "invalid_sequencer_mode", Message: "invalid sequencer mode"},
	18: {Kind: "invalid_proof_system", Message: "invalid proof system"},
	19: {Kind: "based_sequencer_only", Message: "based settlement requires a based sequencer"},
	20: {Kind: "challenge_bond_required", Message: "a challenge bond is required"},
	21: {Kind: "verification_key_missing", Message: "ZK verification key not configured for the rollup", Hint: "register one with MsgSetVerificationKey (chain v3.2.7+) before the rollup's first batch"},
	22: {Kind: "stark_not_supported", Message: "STARK verification is not available for this rollup"},
	23: {Kind: "proof_verify_failed", Message: "ZK proof verification failed"},
	24: {Kind: "no_open_challenge", Message: "no open challenge for this batch"},
	25: {Kind: "batch_not_challenged", Message: "batch is not challenged"},
	26: {Kind: "data_unavailable", Message: "no DA blob matches the batch's data hash", Hint: "post the data with MsgPostRollupData (chain v3.2.8+) and carry its SHA-256, or leave data_hash empty"},
	27: {Kind: "batch_not_finalized", Message: "withdrawals need a finalized batch"},
	28: {Kind: "withdrawal_already_done", Message: "withdrawal already executed"},
	29: {Kind: "invalid_withdrawal_proof", Message: "withdrawal proof does not match the batch's withdrawals root", Hint: "build it with NewWithdrawalsTree, using the batch's own binding (v2 from chain v3.2.5)"},
	30: {Kind: "invalid_rollup_id", Message: "invalid rollup id"},
	31: {Kind: "anchor_refused", Message: "the batch's signed state anchor was refused", Hint: "only the rollup creator's registered post-quantum key can sign the anchor"},
	32: {Kind: "insufficient_escrow", Message: "the rollup's escrow does not cover the withdrawal"},
	33: {Kind: "invalid_withdrawal", Message: "malformed withdrawal message"},
	34: {Kind: "params_update_disabled", Message: "rdk parameter updates are not enabled at this height"},
	35: {Kind: "invalid_params", Message: "invalid rdk parameters"},
	36: {Kind: "settlement_pending", Message: "the rollup has a batch that is not settled yet", Hint: "a rollup cannot be stopped, and cannot take more than 4096 waiting batches, while batches are unsettled"},
	37: {Kind: "verification_key_disabled", Message: "verification key registration is not enabled at this height"},
	38: {Kind: "invalid_verification_key", Message: "invalid ZK verification key"},
	39: {Kind: "verification_key_locked", Message: "the verification key can only be changed by governance after the first batch"},
	40: {Kind: "batch_limit_reached", Message: "the rollup reached max_batches_per_block in this block"},
	41: {Kind: "rollup_data_disabled", Message: "rollup data posting is not enabled at this height"},
	42: {Kind: "rollup_data_too_large", Message: "rollup data exceeds the per-message limit", Hint: "see max_posted_data_bytes"},
	43: {Kind: "rollup_data_block_full", Message: "the rollup data limit for this block is reached", Hint: "retry in a later block"},
	44: {Kind: "based_sequencing_disabled", Message: "based sequencing is not enabled at this height"},
	45: {Kind: "based_sequencing_unsupported", Message: "based sequencing is not available for this rollup", Hint: "zk (snark), based settlement and qledger-v1 optimistic rollups only"},
	46: {Kind: "invalid_inbox_range", Message: "the batch does not match the rollup inbox", Hint: "data_hash must be the inbox range commitment up to inbox_end; inbox_end must be 0 on a rollup that is not based"},
	47: {Kind: "rollup_mode_disabled", Message: "this rollup mode is not enabled at this height"},
	48: {Kind: "invalid_rollup_mode", Message: "invalid rollup execution or privacy mode", Hint: "a new optimistic rollup needs execution_vm qledger-v1 and based sequencing; a private rollup must be zk with a Groth16 key"},
	49: {Kind: "submitter_bond_required", Message: "submitter bond required", Hint: "bond at least min_submitter_bond first"},
	50: {Kind: "submitter_bond_locked", Message: "the submitter bond is still locked", Hint: "a full challenge window must pass after the submitter's last batch"},
	51: {Kind: "fraud_not_proven", Message: "the fraud proof does not show the batch invalid"},
	52: {Kind: "stark_statement_unsupported", Message: "this STARK verification key proves no rollup statement", Hint: "STARK settlement is paused; use a Groth16 (snark) key"},
	53: {Kind: "invalid_envelope", Message: "the post is not a valid envelope to the rollup's members"},
	54: {Kind: "deposit_pool_not_empty", Message: "the rollup still holds user deposits"},
	55: {Kind: "post_not_tx_visible", Message: "rollup data must be posted where the rollup's watchers read it", Hint: "send MsgPostRollupData as a top-level message of its own transaction, not inside authz or a group proposal"},
	56: {Kind: "batch_rewards_disabled", Message: "batch rewards are not enabled at this height"},
	57: {Kind: "invalid_batch_reward_commitment", Message: "invalid batch reward commitment", Hint: "commit in an earlier block than the batch, at most 15 indexes ahead of the next batch, to BatchRewardCommitment(chainID, batch, committer)"},
	58: {Kind: "batch_reward_not_claimable", Message: "the batch reward cannot be claimed", Hint: "only the account that committed to the batch in an earlier block can claim, once, and not when submission already bound the payee"},
	70: {Kind: "deposits_unresolved", Message: "deposits made before the switch are not resolved"},
}

// PqcErrors is the pqc codespace codes a rollup operator meets when the kit
// registers its post-quantum keys.
var PqcErrors = map[uint32]RdkErrorInfo{
	8:   {Kind: "pqc_no_key", Message: "this account has no post-quantum key yet, so it may send only its key registration", Hint: "register the key first (MsgRegisterPQCKeyV2 with a proof of possession); the kit does this before the first transaction when the key is not on chain"},
	20:  {Kind: "pqc_hybrid_required", Message: "this account has a post-quantum key, so every transaction needs the hybrid signature", Hint: "sign hybrid with the registered key (give the client its post-quantum keypair)"},
	7:   {Kind: "pqc_key_already_registered", Message: "this account already has a post-quantum key", Hint: "nothing to do when it is this key; otherwise sign with the registered key or rotate it"},
	230: {Kind: "pqc_weak_key", Message: "the post-quantum public key gives no post-quantum protection", Hint: "generate a new key pair with the SDK; this key cannot be registered"},
	231: {Kind: "pqc_proof_of_possession", Message: "the key registration has no valid proof of possession", Hint: "the registration must carry the key's own signature over its proof bytes for this chain id and account; the kit adds it, so update the kit and send the registration again once (a missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee)"},
	232: {Kind: "pqc_key_reused", Message: "this post-quantum key was used by this account before", Hint: "rotate to a key the account never held"},
	233: {Kind: "pqc_last_algorithm", Message: "no active post-quantum signature algorithm would remain"},
	234: {Kind: "pqc_maintenance_needs_hybrid", Message: "key maintenance from an account with a key needs the hybrid signature", Hint: "sign the rotation or migration hybrid with the account's current key"},
	250: {Kind: "kem_registry_disabled", Message: "the KEM key registry is not enabled on this chain yet"},
	251: {Kind: "invalid_kem_key", Message: "invalid KEM public key", Hint: "publish an ML-KEM-1024 encapsulation key (1568 bytes)"},
	252: {Kind: "kem_key_not_found", Message: "the recipient has no KEM key published"},
	253: {Kind: "kem_key_unchanged", Message: "this KEM key is already published for this account"},
	254: {Kind: "kem_needs_signature_key", Message: "publishing a KEM key needs a registered post-quantum signature key", Hint: "register the account's ML-DSA-87 key first"},
}

// sdkSimulateErrors are the SDK codes a fee simulation commonly refuses with.
var sdkSimulateErrors = map[uint32]RdkErrorInfo{
	4:  {Kind: "unauthorized", Message: "unauthorized"},
	5:  {Kind: "insufficient_funds", Message: "insufficient funds"},
	11: {Kind: "out_of_gas", Message: "out of gas"},
	13: {Kind: "insufficient_fee", Message: "insufficient fee", Hint: "pay at least 0.1 uqor per unit of gas"},
	19: {Kind: "tx_in_mempool", Message: "the transaction is already in the mempool"},
	32: {Kind: "wrong_sequence", Message: "incorrect account sequence"},
}

// alreadyRejected is rdk 9 when another challenger had the batch rejected
// first ("batch N is rejected: batch already finalized").
var alreadyRejected = RdkErrorInfo{Kind: "batch_already_rejected", Message: "the batch was already rejected by another challenger", Hint: "nothing to do: the fraud was caught; the challenge that won took the bond"}

var isRejectedRe = regexp.MustCompile(`\bis rejected\b`)

// ChainErrorText is the chain's own text for each code this kit decodes, as
// it appears in a refusal at fee simulation (which carries the text but no
// code), by codespace.
var ChainErrorText = map[string]map[uint32]string{
	"rdk": {
		2: "rollup not found", 3: "rollup already exists", 4: "rollup not active", 5: "maximum rollups reached",
		6: "insufficient stake amount", 7: "unauthorized \u2014 only creator can manage rollup", 8: "batch not found",
		9: "batch already finalized", 10: "challenge window closed or not applicable", 11: "invalid proof",
		12: "proof required for this settlement mode", 13: "DA blob exceeds maximum size", 14: "DA blob not found",
		15: "Celestia DA backend is stubbed in v1.3.0", 16: "invalid settlement mode", 17: "invalid sequencer mode",
		18: "invalid proof system", 19: "based settlement requires based sequencer", 20: "challenge bond is required",
		21: "ZK verification key not configured for rollup", 22: "STARK proof verification is not yet supported",
		23: "ZK proof verification failed", 24: "no open challenge for this batch", 25: "batch is not in challenged state",
		26: "batch data not available: no DA blob matches the data hash",
		27: "batch is not finalized: cross-layer withdrawals require a finalized batch",
		28: "withdrawal already executed", 29: "withdrawal proof does not match the batch withdrawals root",
		30: "invalid rollup id", 31: "the signed state anchor for this batch was refused",
		32: "rollup escrow does not cover the withdrawal", 33: "malformed withdrawal message",
		34: "rdk parameter updates are not enabled at this height", 35: "invalid rdk parameters",
		36: "rollup has a batch that is not settled yet", 37: "rdk verification key registration is not enabled at this height",
		38: "invalid ZK verification key", 39: "verification key can only be changed by governance after the first batch",
		40: "rollup reached max_batches_per_block in this block", 41: "rollup data posting is not enabled at this height",
		42: "rollup data exceeds the per-message limit", 43: "rollup data limit for this block reached",
		44: "based sequencing is not enabled at this height", 45: "based sequencing is not available for this rollup",
		46: "batch does not match the rollup inbox", 47: "this rollup mode is not enabled at this height",
		48: "invalid rollup execution or privacy mode", 49: "submitter bond required", 50: "submitter bond is still locked",
		51: "fraud proof does not show the batch invalid", 52: "this STARK verification key proves no rollup statement",
		53: "post is not a valid envelope to the rollup's members", 54: "rollup still holds user deposits",
		55: "rollup data must be posted where the rollup's watchers read it", 56: "batch rewards are not enabled at this height",
		57: "invalid batch reward commitment", 58: "batch reward cannot be claimed",
		70: "deposits made before the switch are not resolved",
	},
	"pqc": {
		7: "PQC account already registered", 8: "classical fallback not allowed", 20: "hybrid PQC signature required", 230: "PQC public key gives no post-quantum protection",
		231: "PQC proof of possession does not verify", 232: "PQC key was used by this account before",
		233: "no active PQC signature algorithm would remain", 234: "PQC key maintenance from a keyed account needs the hybrid signature",
		250: "the KEM key registry is not enabled on this chain yet", 251: "invalid KEM public key",
		252: "no KEM key published for this account", 253: "this KEM key is already published for this account",
		254: "publishing a KEM key needs a registered post-quantum signature key",
	},
	"sdk": {
		4: "unauthorized", 5: "insufficient funds", 11: "out of gas", 13: "insufficient fee",
		19: "tx already in mempool", 32: "incorrect account sequence",
	},
}

// DecodedSimulateError is a refusal at fee simulation, decoded from its text.
type DecodedSimulateError struct {
	// Code is the registered code, 0 when the text names no code this kit knows.
	Code uint32
	// Codespace is "rdk", "pqc" or "sdk"; "" when unknown.
	Codespace string
	Kind      string
	// Message is the readable message, with the case detail when there is one.
	Message string
	Hint    string
	// Detail is what the chain said about this case, before the registered text.
	Detail string
	Raw    string
}

func (e *DecodedSimulateError) Error() string {
	msg := e.Message
	if e.Hint != "" {
		msg += " (" + e.Hint + ")"
	}
	if e.Code == 0 {
		return "simulate failed: " + msg
	}
	return msg + " [" + e.Codespace + " " + itoa(e.Code) + "; refused at fee simulation, nothing was sent]"
}

func itoa(v uint32) string {
	if v == 0 {
		return "0"
	}
	var b [10]byte
	i := len(b)
	for v > 0 {
		i--
		b[i] = byte('0' + v%10)
		v /= 10
	}
	return string(b[i:])
}

var messageIndexRe = regexp.MustCompile(`^message index: \d+: `)

// DecodeSimulateError decodes a refusal at fee simulation. A simulation
// carries the chain's error text but no code ("... message index: 0:
// <detail>: <registered text> [file:line] ..."; without the message index,
// the text after the last "desc = "), so the registered text is matched back
// to its code: the longest known text the message ends with (before the
// bracketed source location), else the longest known text anywhere in it.
func DecodeSimulateError(text string) *DecodedSimulateError {
	raw := text
	body := raw
	if marker := strings.LastIndex(raw, "message index: "); marker >= 0 {
		if m := messageIndexRe.FindString(raw[marker:]); m != "" {
			body = raw[marker+len(m):]
		}
	} else if d := strings.LastIndex(raw, "desc = "); d >= 0 {
		body = raw[d+len("desc = "):]
	}
	if br := strings.Index(body, " ["); br >= 0 {
		body = body[:br]
	}
	head := strings.TrimSpace(body)
	var (
		found    bool
		bestCS   string
		bestCode uint32
		bestText string
		bestEnds bool
	)
	for _, cs := range []string{"rdk", "pqc", "sdk"} {
		codes := make([]uint32, 0, len(ChainErrorText[cs]))
		for c := range ChainErrorText[cs] {
			codes = append(codes, c)
		}
		sort.Slice(codes, func(i, j int) bool { return codes[i] < codes[j] })
		for _, code := range codes {
			t := ChainErrorText[cs][code]
			ends := strings.HasSuffix(head, t)
			if !ends && !strings.Contains(head, t) {
				continue
			}
			better := !found || (ends && !bestEnds) || (ends == bestEnds && len(t) > len(bestText))
			if better {
				found, bestCS, bestCode, bestText, bestEnds = true, cs, code, t, ends
			}
		}
	}
	if !found {
		msg := head
		if msg == "" {
			msg = raw
		}
		return &DecodedSimulateError{Kind: "unknown", Message: msg, Raw: raw}
	}
	detail := ""
	if bestEnds {
		detail = strings.TrimRight(head[:len(head)-len(bestText)], ": \t\n")
	}
	var info RdkErrorInfo
	switch bestCS {
	case "rdk":
		info = RdkErrors[bestCode]
		if bestCode == 9 && isRejectedRe.MatchString(head) {
			info = alreadyRejected
		}
	case "pqc":
		info = PqcErrors[bestCode]
	default:
		info = sdkSimulateErrors[bestCode]
	}
	msg := info.Message
	if detail != "" {
		msg += ": " + detail
	}
	return &DecodedSimulateError{Code: bestCode, Codespace: bestCS, Kind: info.Kind, Message: msg, Hint: info.Hint, Detail: detail, Raw: raw}
}

// DecodedRdkTxError is a refused transaction, named.
type DecodedRdkTxError struct {
	Code      uint32
	Codespace string
	// Kind is the stable name of an rdk refusal (e.g. "invalid_rollup_mode");
	// empty outside the rdk codespace or for an unknown code.
	Kind string
	// Message is the readable reason, with the hint appended when there is one.
	Message string
	Hint    string
	RawLog  string
}

func (e *DecodedRdkTxError) Error() string {
	cs := e.Codespace
	if cs == "" {
		cs = "sdk"
	}
	msg := "tx failed: " + cs + ": " + e.Message
	if e.RawLog != "" {
		msg += ": " + e.RawLog
	}
	return msg
}

// DecodeRdkTxError names a refusal by (code, codespace, rawLog): the rdk
// codespace from RdkErrors, anything else through the SDK's DecodeTxError. A
// zero code is success and returns nil.
func DecodeRdkTxError(code uint32, codespace, rawLog string) *DecodedRdkTxError {
	if code == 0 {
		return nil
	}
	if codespace == "rdk" || codespace == "pqc" {
		table := RdkErrors
		if codespace == "pqc" {
			table = PqcErrors
		}
		info, ok := table[code]
		if codespace == "rdk" && code == 9 && isRejectedRe.MatchString(rawLog) {
			info, ok = alreadyRejected, true
		}
		if ok {
			msg := info.Message
			if info.Hint != "" {
				msg += " (" + info.Hint + ")"
			}
			return &DecodedRdkTxError{Code: code, Codespace: codespace, Kind: info.Kind, Message: msg, Hint: info.Hint, RawLog: rawLog}
		}
	}
	base := sdktx.DecodeTxError(code, codespace, rawLog)
	return &DecodedRdkTxError{Code: code, Codespace: codespace, Message: base.Reason, RawLog: rawLog}
}
