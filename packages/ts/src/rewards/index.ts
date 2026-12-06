/**
 * Batch rewards of based rollups (chain v3.3.0+, protocol switch
 * `rdk-batch-rewards`).
 *
 * On a based rollup a share of every `MsgPostRollupData` fee is held for the
 * submitter of the batch that consumes the post; the rest goes to the fee
 * collector as before. The share is `prover_reward_bps` on a based zk rollup
 * and `proposer_reward_bps` on a based rollup without a validity proof (a
 * qledger-v1 rollup's bonded submitter, a based-settlement rollup's
 * sequencer); both default to 1000 (10%) and are capped at 5000 (50%), and
 * `batch_rewards_off` turns them off. A batch claims the shares of its inbox
 * range when it is bound and is paid once when it is final (at once for a zk
 * batch, after the window for a qledger-v1 batch, after the based delay for a
 * based-settlement batch). A rejected batch is never paid; its posts' share
 * is earned by the batch that consumes them again. Nothing is minted: what a
 * stopped rollup, or one that leaves based sequencing, still holds goes to
 * the fee collector.
 */
import { sha256 } from "@noble/hashes/sha256";
import type { ParamsView } from "../client/views";

/** Default prover share, basis points. */
export const DEFAULT_PROVER_REWARD_BPS = 1000;
/** Default proposer share, basis points. */
export const DEFAULT_PROPOSER_REWARD_BPS = 1000;
/** Highest share either parameter may take, basis points. */
export const MAX_BATCH_REWARD_BPS = 5000;
/** Smallest number of bytes a post is billed at. */
export const MIN_BILLABLE_POST_BYTES = 1024;
/** Default data fee per billable byte, uqor. */
export const DEFAULT_POSTED_DATA_FEE_PER_BYTE = 10;

/** The fee of a post of `size` bytes at `feePerByte` uqor per billable byte. */
export function postedDataFee(size: number | bigint, feePerByte: number | bigint = DEFAULT_POSTED_DATA_FEE_PER_BYTE): bigint {
  const n = BigInt(size);
  const billable = n < BigInt(MIN_BILLABLE_POST_BYTES) ? BigInt(MIN_BILLABLE_POST_BYTES) : n;
  return billable * BigInt(feePerByte);
}

/**
 * The part of `fee` held for a batch reward at `bps` basis points, rounded
 * down exactly as the chain does (a value above the cap counts as the cap).
 */
export function batchRewardShare(fee: number | bigint | string, bps: number): bigint {
  const b = BigInt(Math.min(Math.max(Math.trunc(bps), 0), MAX_BATCH_REWARD_BPS));
  return (BigInt(fee) * b) / 10000n;
}

/**
 * The share, in basis points, a post on a rollup holds for batch rewards:
 * none unless the rollup is based; the prover share on a zk rollup, the
 * proposer share on any other. Reads the effective values of `params`
 * (defaults when the node does not serve them yet).
 */
export function batchRewardBps(
  params: Pick<ParamsView, "proverRewardBps" | "proposerRewardBps" | "batchRewardsOff">,
  rollup: { settlementMode: string; sequencing: string },
): number {
  if (rollup.sequencing !== "based" || params.batchRewardsOff) return 0;
  if (rollup.settlementMode === "zk") return params.proverRewardBps ?? DEFAULT_PROVER_REWARD_BPS;
  return params.proposerRewardBps ?? DEFAULT_PROPOSER_REWARD_BPS;
}

/**
 * The reward a batch earns for the posts it consumes: the sum of each post's
 * share. `posts` are the payload sizes in bytes (or the fees, with
 * `fees: true`) of the posts after the consumed position up to the batch's
 * `inbox_end`; deposits to a qledger-v1 rollup pay no fee and earn nothing.
 */
export function expectedBatchReward(
  posts: Array<number | bigint>,
  bps: number,
  opts: { feePerByte?: number | bigint; fees?: boolean } = {},
): bigint {
  let total = 0n;
  for (const p of posts) {
    const fee = opts.fees ? BigInt(p) : postedDataFee(p, opts.feePerByte);
    total += batchRewardShare(fee, bps);
  }
  return total;
}

/**
 * Reward commitments (chain v3.3.0+, `rdk-batch-rewards`).
 *
 * A based batch's reward is paid to the account that committed to that exact
 * batch with `MsgCommitBatchReward` in an EARLIER block, and that the batch's
 * `MsgSubmitBatch.reward_to` names (empty: the sequencer). A batch nobody
 * committed to settles normally but pays nobody: its claim stays in the
 * rollup's pool. So a prover or proposer must:
 *   1. build the batch, compute `batchRewardCommitment(chainId, batch,
 *      itsAddress)` and send `MsgCommitBatchReward{committer, rollup_id,
 *      batch_index, commitment}` (batch_index at most 15 ahead of the next);
 *   2. in a later block, send `MsgSubmitBatch` with `reward_to` = its address.
 * A copy of the submit transaction pays the original committer.
 */
export interface BatchContent {
  rollupId: string;
  batchIndex: number | bigint;
  stateRoot: Uint8Array;
  prevStateRoot?: Uint8Array;
  txCount?: number | bigint;
  dataHash?: Uint8Array;
  proof?: Uint8Array;
  withdrawalsRoot?: Uint8Array;
  anchorSignature?: Uint8Array;
  validatorSetHash?: Uint8Array;
  inboxEnd?: number | bigint;
}

/** Largest distance of a commitment's batch index ahead of the next index, plus one. */
export const MAX_BATCH_REWARD_COMMIT_AHEAD = 16;

const enc = new TextEncoder();

function cat(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function be(n: number | bigint, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes);
  let v = BigInt(n);
  // refuse a value the field cannot hold instead of keeping only its low bytes
  if (v < 0n || v >= 1n << BigInt(8 * bytes)) {
    throw new RangeError(`value ${v} does not fit in ${bytes} bytes`);
  }
  for (let i = bytes - 1; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}
// length-prefixed fields: a field longer than its prefix can say is refused (never truncated)
const lp32 = (b: Uint8Array = new Uint8Array()) => {
  if (b.length > 0xffffffff) throw new RangeError(`field of ${b.length} bytes is longer than a 4-byte length prefix allows`);
  return cat([be(b.length, 4), b]);
};
const lp16 = (s: string) => {
  const b = enc.encode(s);
  if (b.length > 0xffff) throw new RangeError(`field of ${b.length} bytes is longer than a 2-byte length prefix allows`);
  return cat([be(b.length, 2), b]);
};

/** The batch content hash: every field of MsgSubmitBatch but the sequencer and reward_to. */
export function batchContentHash(b: BatchContent): Uint8Array {
  return sha256(
    cat([
      enc.encode("qorechain-rdk-batch-content-v1"),
      lp16(b.rollupId),
      be(b.batchIndex, 8),
      lp32(b.stateRoot),
      lp32(b.prevStateRoot),
      be(b.txCount ?? 0, 8),
      lp32(b.dataHash),
      lp32(b.proof),
      lp32(b.withdrawalsRoot),
      lp32(b.anchorSignature),
      lp32(b.validatorSetHash),
      be(b.inboxEnd ?? 0, 8),
    ]),
  );
}

/** The 32-byte commitment `committer` (bech32) sends in MsgCommitBatchReward. */
export function batchRewardCommitment(chainId: string, b: BatchContent, committer: string): Uint8Array {
  return sha256(
    cat([
      enc.encode("qorechain-rdk-batch-reward-v1"),
      lp16(chainId),
      lp16(b.rollupId),
      be(b.batchIndex, 8),
      batchContentHash(b),
      lp16(committer),
    ]),
  );
}
