"""Readable decoding of a transaction the ``rdk`` module refused.

The ``rdk`` module's error codes, copied from the chain's error registry, each
with a stable ``kind`` and, for the ones a rollup operator meets, a hint on what
to do about it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

#: The ``rdk`` codespace, code by code, as the chain registers it:
#: ``code -> (kind, message, hint or None)``.
RDK_ERRORS: dict[int, tuple[str, str, Optional[str]]] = {
    2: ("rollup_not_found", "rollup not found", None),
    3: ("rollup_already_exists", "rollup already exists", None),
    4: ("rollup_not_active", "rollup not active", None),
    5: ("max_rollups_reached", "maximum rollups reached", "every max_rollups slot is taken"),
    6: ("insufficient_stake", "insufficient stake amount", "stake at least min_stake_for_rollup"),
    7: ("unauthorized", "only the rollup creator can do this", None),
    8: ("batch_not_found", "batch not found", None),
    9: ("batch_exists", "a batch with this index already exists", None),
    10: (
        "challenge_window_closed",
        "challenge window closed or not applicable",
        "a batch can be challenged only while its own window is open",
    ),
    11: ("invalid_proof", "invalid proof", None),
    12: ("proof_required", "proof required for this settlement mode", None),
    13: ("da_blob_too_large", "DA blob exceeds the maximum size", None),
    14: ("da_blob_not_found", "DA blob not found", None),
    15: ("celestia_unavailable", "Celestia data availability is not active", None),
    16: ("invalid_settlement_mode", "invalid settlement mode", None),
    17: ("invalid_sequencer_mode", "invalid sequencer mode", None),
    18: ("invalid_proof_system", "invalid proof system", None),
    19: ("based_sequencer_only", "based settlement requires a based sequencer", None),
    20: ("challenge_bond_required", "a challenge bond is required", None),
    21: (
        "verification_key_missing",
        "ZK verification key not configured for the rollup",
        "register one with MsgSetVerificationKey (chain v3.2.7+) before the rollup's first batch",
    ),
    22: ("stark_not_supported", "STARK verification is not available for this rollup", None),
    23: ("proof_verify_failed", "ZK proof verification failed", None),
    24: ("no_open_challenge", "no open challenge for this batch", None),
    25: ("batch_not_challenged", "batch is not challenged", None),
    26: (
        "data_unavailable",
        "no DA blob matches the batch's data hash",
        "post the data with MsgPostRollupData (chain v3.2.8+) and carry its SHA-256, or leave data_hash empty",
    ),
    27: ("batch_not_finalized", "withdrawals need a finalized batch", None),
    28: ("withdrawal_already_done", "withdrawal already executed", None),
    29: (
        "invalid_withdrawal_proof",
        "withdrawal proof does not match the batch's withdrawals root",
        "build it with withdrawalsTree, using the batch's own binding (v2 from chain v3.2.5)",
    ),
    30: ("invalid_rollup_id", "invalid rollup id", None),
    31: (
        "anchor_refused",
        "the batch's signed state anchor was refused",
        "only the rollup creator's registered post-quantum key can sign the anchor",
    ),
    32: ("insufficient_escrow", "the rollup's escrow does not cover the withdrawal", None),
    33: ("invalid_withdrawal", "malformed withdrawal message", None),
    34: (
        "params_update_disabled",
        "rdk parameter updates are not enabled at this height",
        None,
    ),
    35: ("invalid_params", "invalid rdk parameters", None),
    36: (
        "settlement_pending",
        "the rollup has a batch that is not settled yet",
        "a rollup cannot be stopped, and cannot take more than 4096 waiting batches, while "
        "batches are unsettled",
    ),
    37: (
        "verification_key_disabled",
        "verification key registration is not enabled at this height",
        None,
    ),
    38: ("invalid_verification_key", "invalid ZK verification key", None),
    39: (
        "verification_key_locked",
        "the verification key can only be changed by governance after the first batch",
        None,
    ),
    40: (
        "batch_limit_reached",
        "the rollup reached max_batches_per_block in this block",
        None,
    ),
    41: ("rollup_data_disabled", "rollup data posting is not enabled at this height", None),
    42: (
        "rollup_data_too_large",
        "rollup data exceeds the per-message limit",
        "see max_posted_data_bytes",
    ),
    43: (
        "rollup_data_block_full",
        "the rollup data limit for this block is reached",
        "retry in a later block",
    ),
    44: ("based_sequencing_disabled", "based sequencing is not enabled at this height", None),
    45: (
        "based_sequencing_unsupported",
        "based sequencing is not available for this rollup",
        "zk (snark), based settlement and qledger-v1 optimistic rollups only",
    ),
    46: (
        "invalid_inbox_range",
        "the batch does not match the rollup inbox",
        "data_hash must be the inbox range commitment up to inbox_end; inbox_end must be 0 "
        "on a rollup that is not based",
    ),
    47: ("rollup_mode_disabled", "this rollup mode is not enabled at this height", None),
    48: (
        "invalid_rollup_mode",
        "invalid rollup execution or privacy mode",
        "a new optimistic rollup needs execution_vm qledger-v1 and based sequencing; a "
        "private rollup must be zk with a Groth16 key",
    ),
    49: (
        "submitter_bond_required",
        "submitter bond required",
        "bond at least min_submitter_bond first",
    ),
    50: (
        "submitter_bond_locked",
        "the submitter bond is still locked",
        "a full challenge window must pass after the submitter's last batch",
    ),
    51: ("fraud_not_proven", "the fraud proof does not show the batch invalid", None),
    52: (
        "stark_statement_unsupported",
        "this STARK verification key proves no rollup statement",
        "STARK settlement is paused; use a Groth16 (snark) key",
    ),
    53: (
        "invalid_envelope",
        "the post is not a valid envelope to the rollup's members",
        None,
    ),
    54: ("deposit_pool_not_empty", "the rollup still holds user deposits", None),
    55: (
        "post_not_tx_visible",
        "rollup data must be posted where the rollup's watchers read it",
        "send MsgPostRollupData as a top-level message of its own transaction, not inside "
        "authz or a group proposal",
    ),
    56: ("batch_rewards_disabled", "batch rewards are not enabled at this height", None),
    57: (
        "invalid_batch_reward_commitment",
        "invalid batch reward commitment",
        "commit in an earlier block than the batch, at most 15 indexes ahead of the next "
        "batch, to batch_reward_commitment(chain_id, batch, committer)",
    ),
    58: (
        "batch_reward_not_claimable",
        "the batch reward cannot be claimed",
        "only the account that committed to the batch in an earlier block can claim, once, "
        "and not when submission already bound the payee",
    ),
    70: ("deposits_unresolved", "deposits made before the switch are not resolved", None),
}

#: The ``pqc`` codespace codes a rollup operator meets when the kit registers
#: its post-quantum keys: ``code -> (kind, message, hint or None)``.
PQC_ERRORS: dict[int, tuple[str, str, Optional[str]]] = {
    7: (
        "pqc_key_already_registered",
        "this account already has a post-quantum key",
        "nothing to do when it is this key; otherwise sign with the registered key or rotate it",
    ),
    8: (
        "pqc_no_key",
        "this account has no post-quantum key yet, so it may send only its key registration",
        "register the key first (MsgRegisterPQCKeyV2 with a proof of possession); the kit does this before the first transaction when the key is not on chain",
    ),
    20: (
        "pqc_hybrid_required",
        "this account has a post-quantum key, so every transaction needs the hybrid signature",
        "sign hybrid with the registered key (give the client its post-quantum keypair)",
    ),
    230: (
        "pqc_weak_key",
        "the post-quantum public key gives no post-quantum protection",
        "generate a new key pair with the SDK; this key cannot be registered",
    ),
    231: (
        "pqc_proof_of_possession",
        "the key registration has no valid proof of possession",
        "the registration must carry the key's own signature over its proof bytes for this "
        "chain id and account; the kit adds it, so update the kit and send the registration "
        "again (a missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee)",
    ),
    232: (
        "pqc_key_reused",
        "this post-quantum key was used by this account before",
        "rotate to a key the account never held",
    ),
    233: ("pqc_last_algorithm", "no active post-quantum signature algorithm would remain", None),
    234: (
        "pqc_maintenance_needs_hybrid",
        "key maintenance from an account with a key needs the hybrid signature",
        "sign the rotation or migration hybrid with the account's current key",
    ),
    250: ("kem_registry_disabled", "the KEM key registry is not enabled on this chain yet", None),
    251: ("invalid_kem_key", "invalid KEM public key", "publish an ML-KEM-1024 encapsulation key (1568 bytes)"),
    252: ("kem_key_not_found", "the recipient has no KEM key published", None),
    253: ("kem_key_unchanged", "this KEM key is already published for this account", None),
    254: (
        "kem_needs_signature_key",
        "publishing a KEM key needs a registered post-quantum signature key",
        "register the account's ML-DSA-87 key first",
    ),
}

#: The SDK codes a fee simulation commonly refuses with.
SDK_SIMULATE_ERRORS: dict[int, tuple[str, str, Optional[str]]] = {
    4: ("unauthorized", "unauthorized", None),
    5: ("insufficient_funds", "insufficient funds", None),
    11: ("out_of_gas", "out of gas", None),
    13: ("insufficient_fee", "insufficient fee", "pay at least 0.1 uqor per unit of gas"),
    19: ("tx_in_mempool", "the transaction is already in the mempool", None),
    32: ("wrong_sequence", "incorrect account sequence", None),
}

#: The chain's own text for each code this kit decodes, as it appears in a
#: refusal at fee simulation (which carries the text but no code).
CHAIN_ERROR_TEXT: dict[str, dict[int, str]] = {
    "rdk": {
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
    "pqc": {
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
    "sdk": {
        4: "unauthorized",
        5: "insufficient funds",
        11: "out of gas",
        13: "insufficient fee",
        19: "tx already in mempool",
        32: "incorrect account sequence",
    },
}

#: rdk 9 when the batch was rejected by another challenger first
#: ("batch N is rejected: batch already finalized").
_ALREADY_REJECTED = (
    "batch_already_rejected",
    "the batch was already rejected by another challenger",
    "nothing to do: the fraud was caught; the challenge that won took the bond",
)


@dataclass
class DecodedRdkTxError:
    """A refused transaction, named."""

    code: int
    codespace: str
    #: A stable name, e.g. ``"invalid_rollup_mode"``.
    kind: str
    #: The message, with the hint in parentheses when there is one.
    message: str
    hint: Optional[str] = None
    raw_log: Optional[str] = None


def decode_rdk_tx_error(
    code: int, codespace: Optional[str] = None, raw_log: Optional[str] = None
) -> DecodedRdkTxError:
    """The SDK's ``decode_tx_error``, plus the ``rdk`` codespace: an ``rdk``
    code from :data:`RDK_ERRORS` is named here; anything else is decoded by
    the SDK (which falls back to the raw log for a module's own codes)."""
    table = RDK_ERRORS if codespace == "rdk" else PQC_ERRORS if codespace == "pqc" else None
    info = table.get(int(code)) if table is not None else None
    if codespace == "rdk" and int(code) == 9 and re.search(r"\bis rejected\b", raw_log or ""):
        info = _ALREADY_REJECTED
    if info is not None:
        kind, message, hint = info
        return DecodedRdkTxError(
            code=int(code),
            codespace=str(codespace),
            kind=kind,
            message=f"{message} ({hint})" if hint else message,
            hint=hint,
            raw_log=raw_log,
        )
    from qorsdk.errors import decode_tx_error

    decoded = decode_tx_error(code, codespace, raw_log)
    return DecodedRdkTxError(
        code=decoded.code,
        codespace=decoded.codespace,
        kind=decoded.kind,
        message=decoded.message,
        raw_log=decoded.raw_log,
    )


@dataclass
class DecodedSimulateError:
    """A refusal at fee simulation, decoded from its text."""

    #: The registered code, or 0 when the text names no code this kit knows.
    code: int
    #: ``"rdk"``, ``"pqc"`` or ``"sdk"``; ``""`` when unknown.
    codespace: str
    kind: str
    #: The readable message, with the case detail when there is one.
    message: str
    hint: Optional[str]
    #: What the chain said about this case, before the registered text.
    detail: str
    #: The text as received.
    raw: str


def decode_simulate_error(text: str) -> DecodedSimulateError:
    """Decode a refusal at fee simulation.

    A simulation carries the chain's error text but no code (``... message
    index: 0: <detail>: <registered text> [file:line] ...``; without the
    message index, the text after the last ``desc = ``), so the registered
    text is matched back to its code: the longest known text the message ends
    with (before the bracketed source location), else the longest known text
    anywhere in it.
    """
    raw = str(text or "")
    body = raw
    marker = raw.rfind("message index: ")
    if marker >= 0:
        m = re.match(r"message index: \d+: ", raw[marker:])
        if m:
            body = raw[marker + m.end():]
    else:
        desc = raw.rfind("desc = ")
        if desc >= 0:
            body = raw[desc + len("desc = "):]
    bracket = body.find(" [")
    head = (body[:bracket] if bracket >= 0 else body).strip()
    best = None  # (codespace, code, text, ends)
    for codespace in ("rdk", "pqc", "sdk"):
        for code, t in CHAIN_ERROR_TEXT[codespace].items():
            ends = head.endswith(t)
            if not ends and t not in head:
                continue
            if (
                best is None
                or (ends and not best[3])
                or (ends == best[3] and len(t) > len(best[2]))
            ):
                best = (codespace, code, t, ends)
    if best is None:
        return DecodedSimulateError(0, "", "unknown", head or raw, None, "", raw)
    codespace, code, t, ends = best
    detail = head[: len(head) - len(t)].rstrip(": \t\n") if ends else ""
    table = {"rdk": RDK_ERRORS, "pqc": PQC_ERRORS, "sdk": SDK_SIMULATE_ERRORS}[codespace]
    info = table[code]
    if codespace == "rdk" and code == 9 and re.search(r"\bis rejected\b", head):
        info = _ALREADY_REJECTED
    kind, message, hint = info
    return DecodedSimulateError(
        code=code,
        codespace=codespace,
        kind=kind,
        message=f"{message}: {detail}" if detail else message,
        hint=hint,
        detail=detail,
        raw=raw,
    )


__all__ = [
    "RDK_ERRORS",
    "PQC_ERRORS",
    "SDK_SIMULATE_ERRORS",
    "CHAIN_ERROR_TEXT",
    "DecodedRdkTxError",
    "decode_rdk_tx_error",
    "DecodedSimulateError",
    "decode_simulate_error",
]
