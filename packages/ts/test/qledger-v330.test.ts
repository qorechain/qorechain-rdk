import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EMPTY_INBOX_ACC,
  QledgerLedger,
  batchRewardBps,
  batchRewardShare,
  buildQledgerFraudProof,
  bytesToHex,
  checkQledgerFraud,
  executeQledger,
  expectedBatchReward,
  hexToBytes,
  inboxAccumulate,
  inboxRangeHash,
  mapBatchView,
  mapParamsView,
  mapRollupView,
  postedDataFee,
  postedDataHash,
  qledgerEmptyRoot,
  qledgerKeypairFromSeed,
  qledgerWithdrawalProof,
  type QledgerEntry,
} from "../src";

// Vectors written by the chain's own qledger package (core
// x/rdk/qledger TestGoldenVectorsV330): a two-batch inbox with every kind of
// entry, the roots each batch publishes, the withdrawals and their paths, a
// fraud proof, and the v3.3.0 batch reward shares.
const v = JSON.parse(readFileSync(fileURLToPath(new URL("../../_fixtures/v330.json", import.meta.url)), "utf8"));
const env = { chainId: v.chainId, rollupId: v.rollupId };
const entries: QledgerEntry[] = v.entries.map((e: { height: number; poster: string; payload: string }) => ({
  height: e.height,
  poster: e.poster,
  payload: hexToBytes(e.payload),
}));

describe("qledger-v1 executor matches the chain (v3.3.0 vectors)", () => {
  it("derives the accounts from their seeds", () => {
    expect(bytesToHex(qledgerEmptyRoot())).toBe(v.emptyRoot);
    for (const a of v.accounts) {
      const kp = qledgerKeypairFromSeed(a.seed);
      expect(bytesToHex(kp.publicKey)).toBe(a.publicKey);
      expect(bytesToHex(kp.accountId)).toBe(a.id);
    }
  });

  it("extends the inbox accumulator post by post and commits each batch's range", () => {
    let acc: Uint8Array = EMPTY_INBOX_ACC;
    entries.forEach((e, i) => {
      acc = inboxAccumulate({
        ...env,
        prevAcc: acc,
        sequence: BigInt(i + 1),
        height: e.height,
        poster: e.poster,
        dataHash: postedDataHash(e.payload),
      });
      expect(bytesToHex(acc), v.entries[i].note).toBe(v.entries[i].accAfter);
    });
    for (const b of v.batches) {
      const accTo = hexToBytes(v.entries[b.inboxEnd - 1].accAfter);
      const range = inboxRangeHash({ ...env, from: BigInt(b.inboxStart), to: BigInt(b.inboxEnd), accFrom: hexToBytes(b.accFrom), accTo });
      expect(bytesToHex(range)).toBe(b.dataHash);
    }
  });

  it("re-executes both batches to the roots, withdrawals and paths the chain computes", () => {
    const led = new QledgerLedger();
    for (const b of v.batches) {
      expect(bytesToHex(led.root())).toBe(b.prevStateRoot);
      const res = executeQledger(env, led, entries.slice(b.inboxStart, b.inboxEnd));
      expect(bytesToHex(res.stateRoot)).toBe(b.stateRoot);
      expect(bytesToHex(res.withdrawalsRoot)).toBe(b.withdrawalsRoot);
      expect(res.withdrawals.map((w) => [Number(w.index), w.recipient, Number(w.amount)])).toEqual(
        b.withdrawals.map((w: { index: number; recipient: string; amount: number }) => [w.index, w.recipient, w.amount]),
      );
      res.withdrawals.forEach((_, i) => {
        expect(qledgerWithdrawalProof(v.chainId, v.rollupId, res.withdrawals, i).map(bytesToHex)).toEqual(b.withdrawals[i].proof);
      });
    }
  });

  it("builds the chain's fraud proof byte for byte and decides it as the chain does", () => {
    const b = v.batches[v.fraud.batch];
    const parent = new QledgerLedger();
    executeQledger(env, parent, entries.slice(0, b.inboxStart));
    const { proof, honest } = buildQledgerFraudProof(env, parent, b.accFrom, entries.slice(b.inboxStart, b.inboxEnd));
    expect(bytesToHex(proof)).toBe(v.fraud.proof);
    expect(bytesToHex(honest.stateRoot)).toBe(b.stateRoot);
    const claim = {
      inboxStart: b.inboxStart,
      inboxEnd: b.inboxEnd,
      dataHash: b.dataHash,
      prevStateRoot: b.prevStateRoot,
      stateRoot: b.stateRoot,
      withdrawalsRoot: v.fraud.wrongWithdrawalsRoot,
    };
    expect(checkQledgerFraud(env, claim, proof)).toBe(v.fraud.upheldOnWrong);
    expect(checkQledgerFraud(env, { ...claim, withdrawalsRoot: b.withdrawalsRoot }, proof)).toBe(v.fraud.upheldOnHonest);
    // A proof over another range does not apply.
    expect(() => checkQledgerFraud(env, { ...claim, dataHash: v.batches[0].dataHash }, proof)).toThrow(/does not apply/);
  });
});

describe("batch rewards (chain v3.3.0)", () => {
  it("rounds each share as the chain does", () => {
    for (const r of v.rewardShare) {
      expect(batchRewardShare(BigInt(r.fee), r.bps)).toBe(BigInt(r.share));
    }
  });

  it("picks the prover share on a based zk rollup, the proposer share on other based rollups, none otherwise", () => {
    const p = { proverRewardBps: 2500, proposerRewardBps: 700, batchRewardsOff: false };
    expect(batchRewardBps(p, { settlementMode: "zk", sequencing: "based" })).toBe(2500);
    expect(batchRewardBps(p, { settlementMode: "optimistic", sequencing: "based" })).toBe(700);
    expect(batchRewardBps(p, { settlementMode: "based", sequencing: "based" })).toBe(700);
    expect(batchRewardBps(p, { settlementMode: "zk", sequencing: "" })).toBe(0);
    expect(batchRewardBps({ ...p, batchRewardsOff: true }, { settlementMode: "zk", sequencing: "based" })).toBe(0);
    expect(batchRewardBps({}, { settlementMode: "zk", sequencing: "based" })).toBe(1000);
  });

  it("sums a batch's reward over its posts", () => {
    expect(postedDataFee(10)).toBe(10240n);
    expect(postedDataFee(3000, 2)).toBe(6000n);
    expect(expectedBatchReward([9, 9, 3000], 1000)).toBe(1024n + 1024n + 3000n);
    expect(expectedBatchReward([10241n, 9n], 5000, { fees: true })).toBe(5120n + 4n);
  });

  it("reads the reward fields of the views, and their absence from an older node", () => {
    const p = mapParamsView({ max_rollups: 100, prover_reward_bps: 1000, proposer_reward_bps: 1000, batch_rewards_off: false });
    expect([p.proverRewardBps, p.proposerRewardBps, p.batchRewardsOff]).toEqual([1000, 1000, false]);
    const old = mapParamsView({ max_rollups: 100 });
    expect([old.proverRewardBps, old.batchRewardsOff]).toEqual([undefined, undefined]);
    const b = mapBatchView({ rollup_id: "r", reward_claim: "2048", reward_paid: "2048" });
    expect([b.rewardClaim, b.rewardPaid]).toEqual(["2048", "2048"]);
    expect(mapBatchView({ rollup_id: "r" }).rewardPaid).toBe("0");
    expect(mapRollupView({ rollup_id: "r", batch_reward_pool: "1024" }).batchRewardPool).toBe("1024");
  });
});
