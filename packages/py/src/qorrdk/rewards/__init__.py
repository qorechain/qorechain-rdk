"""Batch rewards for based rollups (chain v3.3.0+, ``rdk-batch-rewards``).

A based rollup holds part of every post's data fee for the batches that
consume it: the prover share on a zk rollup, the proposer share on any other.
The reward of a batch is paid to the account that committed to that exact
batch with ``MsgCommitBatchReward`` in an EARLIER block and that the batch's
``MsgSubmitBatch.reward_to`` names. A batch nobody committed to settles
normally but pays nobody.

The commitment binds the chain id, the batch's full content and the
committer, so it cannot be copied by someone who saw the batch in the mempool.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Iterable, Optional, Union

from ..utils.bytes import to_bytes

#: Default prover share of a based zk rollup's data fees, in basis points.
DEFAULT_PROVER_REWARD_BPS = 1000
#: Default proposer share of a based rollup without a validity proof.
DEFAULT_PROPOSER_REWARD_BPS = 1000
#: The highest share the chain accepts, in basis points.
MAX_BATCH_REWARD_BPS = 5000
#: A post is billed for at least this many bytes.
MIN_BILLABLE_POST_BYTES = 1024
#: Default data fee per billable byte, uqor.
DEFAULT_POSTED_DATA_FEE_PER_BYTE = 10
#: How far ahead of the next batch index a commitment may be made.
MAX_BATCH_REWARD_COMMIT_AHEAD = 16

_CONTENT_DOMAIN = b"qorechain-rdk-batch-content-v1"
_COMMIT_DOMAIN = b"qorechain-rdk-batch-reward-v1"
_U64_MAX = (1 << 64) - 1

BytesLike = Union[str, bytes, bytearray, None]


def posted_data_fee(size: int, fee_per_byte: int = DEFAULT_POSTED_DATA_FEE_PER_BYTE) -> int:
    """The fee of a post of ``size`` bytes at ``fee_per_byte`` uqor per billable byte."""
    n = int(size)
    return max(n, MIN_BILLABLE_POST_BYTES) * int(fee_per_byte)


def batch_reward_share(fee: Union[int, str], bps: int) -> int:
    """The part of ``fee`` held for a batch reward at ``bps`` basis points,
    rounded down as the chain does (a value above the cap counts as the cap)."""
    b = min(max(int(bps), 0), MAX_BATCH_REWARD_BPS)
    return int(fee) * b // 10000


def batch_reward_bps(params, rollup) -> int:
    """The share, in basis points, a post on ``rollup`` holds for batch rewards.

    ``params`` reads ``prover_reward_bps``, ``proposer_reward_bps`` and
    ``batch_rewards_off`` (``None`` for the defaults); ``rollup`` reads
    ``settlement_mode`` and ``sequencing``. None unless the rollup is based.
    """
    get = (lambda o, k: o.get(k) if isinstance(o, dict) else getattr(o, k, None))
    if get(rollup, "sequencing") != "based" or get(params, "batch_rewards_off"):
        return 0
    if get(rollup, "settlement_mode") == "zk":
        v = get(params, "prover_reward_bps")
        return DEFAULT_PROVER_REWARD_BPS if v is None else int(v)
    v = get(params, "proposer_reward_bps")
    return DEFAULT_PROPOSER_REWARD_BPS if v is None else int(v)


def expected_batch_reward(
    posts: Iterable[int], bps: int, *, fee_per_byte: int = DEFAULT_POSTED_DATA_FEE_PER_BYTE, fees: bool = False
) -> int:
    """The reward a batch earns for the posts it consumes: the sum of each
    post's share. ``posts`` are payload sizes in bytes (or fees, with
    ``fees=True``)."""
    total = 0
    for p in posts:
        fee = int(p) if fees else posted_data_fee(p, fee_per_byte)
        total += batch_reward_share(fee, bps)
    return total


@dataclass
class BatchContent:
    """The batch fields a reward commitment binds (those of ``MsgSubmitBatch``)."""

    rollup_id: str
    batch_index: int
    state_root: BytesLike = None
    prev_state_root: BytesLike = None
    tx_count: int = 0
    data_hash: BytesLike = None
    proof: BytesLike = None
    withdrawals_root: BytesLike = None
    anchor_signature: BytesLike = None
    validator_set_hash: BytesLike = None
    inbox_end: int = 0


def _b(v: BytesLike) -> bytes:
    return b"" if v is None or v == "" else to_bytes(v)


def _u64(v: int, name: str) -> bytes:
    n = int(v)
    if n < 0 or n > _U64_MAX:
        raise ValueError(f"{name} {n} is out of the uint64 range")
    return n.to_bytes(8, "big")


def _lp16(v: bytes, name: str) -> bytes:
    if len(v) > 0xFFFF:
        raise ValueError(f"{name} is {len(v)} bytes, above 65535")
    return len(v).to_bytes(2, "big") + v


def _lp32(v: bytes, name: str) -> bytes:
    if len(v) > 0xFFFFFFFF:
        raise ValueError(f"{name} is too long")
    return len(v).to_bytes(4, "big") + v


def _content(batch) -> BatchContent:
    if isinstance(batch, BatchContent):
        return batch
    if isinstance(batch, dict):
        return BatchContent(**batch)
    return BatchContent(
        rollup_id=batch.rollup_id,
        batch_index=int(batch.batch_index),
        state_root=getattr(batch, "state_root", None),
        prev_state_root=getattr(batch, "prev_state_root", None),
        tx_count=int(getattr(batch, "tx_count", 0) or 0),
        data_hash=getattr(batch, "data_hash", None),
        proof=getattr(batch, "proof", None),
        withdrawals_root=getattr(batch, "withdrawals_root", None),
        anchor_signature=getattr(batch, "anchor_signature", None),
        validator_set_hash=getattr(batch, "validator_set_hash", None),
        inbox_end=int(getattr(batch, "inbox_end", 0) or 0),
    )


def batch_content_hash(batch) -> bytes:
    """SHA-256 over the batch's full content, as the chain computes it."""
    b = _content(batch)
    data = (
        _CONTENT_DOMAIN
        + _lp16(b.rollup_id.encode(), "rollup id")
        + _u64(b.batch_index, "batch index")
        + _lp32(_b(b.state_root), "state root")
        + _lp32(_b(b.prev_state_root), "prev state root")
        + _u64(b.tx_count, "tx count")
        + _lp32(_b(b.data_hash), "data hash")
        + _lp32(_b(b.proof), "proof")
        + _lp32(_b(b.withdrawals_root), "withdrawals root")
        + _lp32(_b(b.anchor_signature), "anchor signature")
        + _lp32(_b(b.validator_set_hash), "validator set hash")
        + _u64(b.inbox_end, "inbox end")
    )
    return hashlib.sha256(data).digest()


def batch_reward_commitment(chain_id: str, batch, committer: str) -> bytes:
    """The commitment ``MsgCommitBatchReward`` carries: SHA-256 over the chain
    id, the batch's id and index, its content hash and the committer."""
    b = _content(batch)
    data = (
        _COMMIT_DOMAIN
        + _lp16(chain_id.encode(), "chain id")
        + _lp16(b.rollup_id.encode(), "rollup id")
        + _u64(b.batch_index, "batch index")
        + batch_content_hash(b)
        + _lp16(committer.encode(), "committer")
    )
    return hashlib.sha256(data).digest()


__all__ = [
    "DEFAULT_PROVER_REWARD_BPS",
    "DEFAULT_PROPOSER_REWARD_BPS",
    "MAX_BATCH_REWARD_BPS",
    "MIN_BILLABLE_POST_BYTES",
    "DEFAULT_POSTED_DATA_FEE_PER_BYTE",
    "MAX_BATCH_REWARD_COMMIT_AHEAD",
    "BatchContent",
    "posted_data_fee",
    "batch_reward_share",
    "batch_reward_bps",
    "expected_batch_reward",
    "batch_content_hash",
    "batch_reward_commitment",
]
