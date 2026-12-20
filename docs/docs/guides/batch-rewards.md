---
id: batch-rewards
title: Batch rewards (based rollups)
sidebar_position: 17
---

# Batch rewards (based rollups)

From chain v3.3.0 a based rollup holds part of every post's data fee for the
batches that consume it: the prover share on a zk rollup, the proposer share on
any other (both 10% by default, at most 50%). The reward of a batch is paid to
the account that committed to that exact batch **in an earlier block** and that
the batch names in `rewardTo`. A batch nobody committed to settles normally but
pays nobody.

## How it works

1. **Commit.** Before submitting, the account that will be paid sends
   `MsgCommitBatchReward` with a commitment over the chain id, the batch's full
   content and its own address. Two rules apply at once: the commitment must be
   for a batch index from the next one up to 15 ahead (next..next+15), and it
   expires after `batch_reward_commit_ttl_blocks` blocks. Read the TTL from
   `/qorechain/rdk/v1/params` (`rdk.params()`) rather than hard-coding it; the
   testnet has 1200. Expired commitments are pruned a few per block.
2. **Submit.** In a later block, submit the batch with `rewardTo` set to that
   account. The chain checks the commitment against the batch as submitted.
3. **Get paid.** When the batch finalizes, the reward is paid to `rewardTo`.
   If the batch was submitted without `rewardTo`, the committed account can
   claim it once with `MsgClaimBatchReward`.

Because the commitment covers the batch's content, nobody can copy a pending
batch from the mempool and take its reward.

## TypeScript

```ts
const batch = { rollupId, batchIndex, stateRoot, prevStateRoot, txCount, dataHash, inboxEnd };

// 1. Commit (an earlier block than the batch).
await tx.commitBatchReward({ batch });

// 2. Submit, naming the committed account.
await tx.submitBatch({ ...batch, rewardTo: tx.address });

// 3. Or, if it was submitted without rewardTo, claim after it finalizes.
await tx.claimBatchReward({ rollupId, batchIndex });
```

The other languages have the same pieces:

| | Commitment | Commit message | Claim message |
|---|---|---|---|
| Go | `BatchRewardCommitment` | `NewMsgCommitBatchReward` | `MsgClaimBatchReward` |
| Python | `batch_reward_commitment` | `commit_batch_reward_msg` | `claim_batch_reward_msg` |
| Rust | `batch_reward_commitment` | `commit_batch_reward_msg` / `RdkTxClient::commit_batch_reward` | `claim_batch_reward_msg` / `RdkTxClient::claim_batch_reward` |
| Java | `BatchRewards.commitment` | `Messages.commitBatchRewardMsg` / `RdkTxClient.commitBatchReward` | `Messages.claimBatchRewardMsg` / `RdkTxClient.claimBatchReward` |

## What a batch earns

`expectedBatchReward(posts, bps, { feePerByte })` adds up the share of each post a
batch consumes (each post is billed for at least 1024 bytes).
`batchRewardBps(params, rollup)` picks the share from the live params: none unless the rollup
is based, the prover share on a zk rollup, the proposer share otherwise.

The views carry the live numbers: `prover_reward_bps`, `proposer_reward_bps`,
`batch_rewards_off` and `batch_reward_commit_ttl_blocks` on the params,
`batch_reward_pool` on the rollup, and `reward_claim`, `reward_paid` and
`reward_to` on each batch.

## Refusals

| Code | Meaning | What to do |
|---|---|---|
| rdk 56 | Batch rewards are not enabled at this height | Wait for the network to enable them |
| rdk 57 | Invalid batch reward commitment | Commit in an earlier block, at most 15 indexes ahead, to the batch exactly as you will submit it |
| rdk 58 | The batch reward cannot be claimed | Only the committed account can claim, once, and not when the submission already named the payee |

A refused fee simulation names these codes too: `decodeSimulateError(text)`
turns the simulation's error text into the code, a stable kind and a hint.
