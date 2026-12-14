//! Batch rewards for based rollups (chain v3.3.0+).
//!
//! A based rollup holds part of every post's data fee for the batches that
//! consume it: the prover share on a zk rollup, the proposer share on any
//! other. The reward of a batch is paid to the account that committed to that
//! exact batch with `MsgCommitBatchReward` in an EARLIER block and that the
//! batch's `MsgSubmitBatch.reward_to` names. A batch nobody committed to
//! settles normally but pays nobody. The commitment binds the chain id, the
//! batch's full content and the committer.

use sha2::{Digest, Sha256};

use crate::tx::codecs::MsgSubmitBatch;

/// Default prover share of a based zk rollup's data fees, in basis points.
pub const DEFAULT_PROVER_REWARD_BPS: i64 = 1000;
/// Default proposer share of a based rollup without a validity proof.
pub const DEFAULT_PROPOSER_REWARD_BPS: i64 = 1000;
/// The highest share the chain accepts.
pub const MAX_BATCH_REWARD_BPS: i64 = 5000;
/// The least a post is billed for, in bytes.
pub const MIN_BILLABLE_POST_BYTES: u64 = 1024;
/// The default data fee per billable byte, uqor.
pub const DEFAULT_POSTED_DATA_FEE_PER_BYTE: u64 = 10;
/// How far ahead of the next batch index a commitment may be made.
pub const MAX_BATCH_REWARD_COMMIT_AHEAD: u64 = 16;

const BATCH_CONTENT_DOMAIN: &[u8] = b"qorechain-rdk-batch-content-v1";
const BATCH_REWARD_DOMAIN: &[u8] = b"qorechain-rdk-batch-reward-v1";

/// A field too long to encode in the commitment.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct RewardError(pub String);

/// The fee of a post of `size` bytes at `fee_per_byte` uqor per billable byte
/// (at least [`MIN_BILLABLE_POST_BYTES`] are billed).
pub fn posted_data_fee(size: u64, fee_per_byte: u64) -> u128 {
    u128::from(size.max(MIN_BILLABLE_POST_BYTES)) * u128::from(fee_per_byte)
}

/// The part of `fee` held for a batch reward at `bps` basis points, rounded
/// down as the chain does (`bps` is clamped to `0..=MAX_BATCH_REWARD_BPS`).
pub fn batch_reward_share(fee: u128, bps: i64) -> u128 {
    let bps = bps.clamp(0, MAX_BATCH_REWARD_BPS) as u128;
    fee * bps / 10_000
}

/// The share, in basis points, a post on a rollup holds for batch rewards:
/// none unless the rollup is based; the prover share on a zk rollup, the
/// proposer share on any other. `None` params mean the defaults.
pub fn batch_reward_bps(
    prover_bps: Option<i64>,
    proposer_bps: Option<i64>,
    rewards_off: bool,
    settlement_mode: &str,
    sequencing: &str,
) -> i64 {
    if sequencing != "based" || rewards_off {
        return 0;
    }
    if settlement_mode == "zk" {
        prover_bps.unwrap_or(DEFAULT_PROVER_REWARD_BPS)
    } else {
        proposer_bps.unwrap_or(DEFAULT_PROPOSER_REWARD_BPS)
    }
}

/// The reward a batch earns for the posts it consumes: the sum of each post's
/// share. `posts` are payload sizes in bytes.
pub fn expected_batch_reward(posts: &[u64], bps: i64, fee_per_byte: u64) -> u128 {
    posts
        .iter()
        .map(|p| batch_reward_share(posted_data_fee(*p, fee_per_byte), bps))
        .sum()
}

fn lp16(out: &mut Vec<u8>, b: &[u8], name: &str) -> Result<(), RewardError> {
    let n = u16::try_from(b.len())
        .map_err(|_| RewardError(format!("{name} is {} bytes, above 65535", b.len())))?;
    out.extend_from_slice(&n.to_be_bytes());
    out.extend_from_slice(b);
    Ok(())
}

fn lp32(out: &mut Vec<u8>, b: &[u8], name: &str) -> Result<(), RewardError> {
    let n = u32::try_from(b.len()).map_err(|_| RewardError(format!("{name} is too long")))?;
    out.extend_from_slice(&n.to_be_bytes());
    out.extend_from_slice(b);
    Ok(())
}

/// SHA-256 over the batch's full content, as the chain computes it (every
/// `MsgSubmitBatch` field but the sequencer and `reward_to`).
pub fn batch_content_hash(b: &MsgSubmitBatch) -> Result<[u8; 32], RewardError> {
    let mut buf = BATCH_CONTENT_DOMAIN.to_vec();
    lp16(&mut buf, b.rollup_id.as_bytes(), "rollup id")?;
    buf.extend_from_slice(&b.batch_index.to_be_bytes());
    lp32(&mut buf, &b.state_root, "state root")?;
    lp32(&mut buf, &b.prev_state_root, "prev state root")?;
    buf.extend_from_slice(&b.tx_count.to_be_bytes());
    lp32(&mut buf, &b.data_hash, "data hash")?;
    lp32(&mut buf, &b.proof, "proof")?;
    lp32(&mut buf, &b.withdrawals_root, "withdrawals root")?;
    lp32(&mut buf, &b.anchor_signature, "anchor signature")?;
    lp32(&mut buf, &b.validator_set_hash, "validator set hash")?;
    buf.extend_from_slice(&b.inbox_end.to_be_bytes());
    Ok(Sha256::digest(&buf).into())
}

/// The commitment `MsgCommitBatchReward` carries: SHA-256 over the chain id,
/// the batch's id and index, its content hash and the committer.
pub fn batch_reward_commitment(
    chain_id: &str,
    b: &MsgSubmitBatch,
    committer: &str,
) -> Result<[u8; 32], RewardError> {
    let content = batch_content_hash(b)?;
    let mut buf = BATCH_REWARD_DOMAIN.to_vec();
    lp16(&mut buf, chain_id.as_bytes(), "chain id")?;
    lp16(&mut buf, b.rollup_id.as_bytes(), "rollup id")?;
    buf.extend_from_slice(&b.batch_index.to_be_bytes());
    buf.extend_from_slice(&content);
    lp16(&mut buf, committer.as_bytes(), "committer")?;
    Ok(Sha256::digest(&buf).into())
}
