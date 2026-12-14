package io.github.qorechain.rdk.rewards;

import io.github.qorechain.rdk.tx.Messages.MsgSubmitBatch;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Batch rewards for based rollups (chain v3.3.0+).
 *
 * <p>A based rollup holds part of every post's data fee for the batches that consume it: the
 * prover share on a zk rollup, the proposer share on any other. The reward of a batch is paid to
 * the account that committed to that exact batch with {@code MsgCommitBatchReward} in an EARLIER
 * block and that the batch's {@code MsgSubmitBatch.rewardTo} names. A batch nobody committed to
 * settles normally but pays nobody. The commitment binds the chain id, the batch's full content
 * and the committer.
 */
public final class BatchRewards {
    private BatchRewards() {}

    /** The default prover share of a based zk rollup's data fees, in basis points. */
    public static final int DEFAULT_PROVER_REWARD_BPS = 1000;
    /** The default proposer share of a based rollup without a validity proof. */
    public static final int DEFAULT_PROPOSER_REWARD_BPS = 1000;
    /** The highest share the chain accepts. */
    public static final int MAX_BATCH_REWARD_BPS = 5000;
    /** The least a post is billed for, in bytes. */
    public static final long MIN_BILLABLE_POST_BYTES = 1024;
    /** The default data fee per billable byte, uqor. */
    public static final long DEFAULT_POSTED_DATA_FEE_PER_BYTE = 10;
    /** How far ahead of the next batch index a commitment may be made. */
    public static final long MAX_BATCH_REWARD_COMMIT_AHEAD = 16;

    private static final byte[] CONTENT_DOMAIN = "qorechain-rdk-batch-content-v1".getBytes(StandardCharsets.UTF_8);
    private static final byte[] REWARD_DOMAIN = "qorechain-rdk-batch-reward-v1".getBytes(StandardCharsets.UTF_8);

    /** The fee of a post of {@code size} bytes (at least {@link #MIN_BILLABLE_POST_BYTES} are billed). */
    public static BigInteger postedDataFee(long size, long feePerByte) {
        long billed = Long.compareUnsigned(size, MIN_BILLABLE_POST_BYTES) < 0 ? MIN_BILLABLE_POST_BYTES : size;
        return new BigInteger(Long.toUnsignedString(billed)).multiply(new BigInteger(Long.toUnsignedString(feePerByte)));
    }

    /** The part of {@code fee} held for a batch reward at {@code bps}, rounded down (bps clamped to 0..5000). */
    public static BigInteger batchRewardShare(BigInteger fee, long bps) {
        long b = Math.max(0, Math.min(MAX_BATCH_REWARD_BPS, bps));
        return fee.multiply(BigInteger.valueOf(b)).divide(BigInteger.valueOf(10_000));
    }

    /**
     * The share, in bps, a post on a rollup holds for batch rewards: none unless the rollup is
     * based; the prover share on a zk rollup, the proposer share on any other. {@code null} params
     * mean the defaults.
     */
    public static long batchRewardBps(Long proverBps, Long proposerBps, boolean rewardsOff, String settlementMode, String sequencing) {
        if (!"based".equals(sequencing) || rewardsOff) {
            return 0;
        }
        if ("zk".equals(settlementMode)) {
            return proverBps != null ? proverBps : DEFAULT_PROVER_REWARD_BPS;
        }
        return proposerBps != null ? proposerBps : DEFAULT_PROPOSER_REWARD_BPS;
    }

    /** The reward a batch earns for the posts it consumes ({@code posts} are payload sizes in bytes). */
    public static BigInteger expectedBatchReward(long[] posts, long bps, long feePerByte) {
        BigInteger total = BigInteger.ZERO;
        for (long p : posts) {
            total = total.add(batchRewardShare(postedDataFee(p, feePerByte), bps));
        }
        return total;
    }

    private static void lp16(ByteArrayOutputStream out, byte[] b, String name) {
        if (b.length > 0xFFFF) {
            throw new IllegalArgumentException(name + " is " + b.length + " bytes, above 65535");
        }
        out.write((b.length >>> 8) & 0xFF);
        out.write(b.length & 0xFF);
        out.writeBytes(b);
    }

    private static void lp32(ByteArrayOutputStream out, byte[] b) {
        int n = b == null ? 0 : b.length;
        out.write((n >>> 24) & 0xFF);
        out.write((n >>> 16) & 0xFF);
        out.write((n >>> 8) & 0xFF);
        out.write(n & 0xFF);
        if (b != null) {
            out.writeBytes(b);
        }
    }

    private static void be64(ByteArrayOutputStream out, long v) {
        for (int i = 7; i >= 0; i--) {
            out.write((int) (v >>> (8 * i)) & 0xFF);
        }
    }

    private static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] utf8(String s) {
        return (s == null ? "" : s).getBytes(StandardCharsets.UTF_8);
    }

    /** SHA-256 over the batch's full content, as the chain computes it (every field but the sequencer and rewardTo). */
    public static byte[] contentHash(MsgSubmitBatch b) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(CONTENT_DOMAIN);
        lp16(out, utf8(b.rollupId), "rollup id");
        be64(out, b.batchIndex);
        lp32(out, b.stateRoot);
        lp32(out, b.prevStateRoot);
        be64(out, b.txCount);
        lp32(out, b.dataHash);
        lp32(out, b.proof);
        lp32(out, b.withdrawalsRoot);
        lp32(out, b.anchorSignature);
        lp32(out, b.validatorSetHash);
        be64(out, b.inboxEnd);
        return sha256(out.toByteArray());
    }

    /** The commitment {@code MsgCommitBatchReward} carries: chain id, batch id and index, content hash, committer. */
    public static byte[] commitment(String chainId, MsgSubmitBatch b, String committer) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(REWARD_DOMAIN);
        lp16(out, utf8(chainId), "chain id");
        lp16(out, utf8(b.rollupId), "rollup id");
        be64(out, b.batchIndex);
        out.writeBytes(contentHash(b));
        lp16(out, utf8(committer), "committer");
        return sha256(out.toByteArray());
    }
}
