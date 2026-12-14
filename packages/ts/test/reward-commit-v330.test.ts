import { describe, expect, it } from "vitest";
import { batchContentHash, batchRewardCommitment, bytesToHex } from "../src";

// Vector from core x/rdk/types TestBatchRewardCommitmentVector.
describe("batch reward commitment (chain v3.3.0)", () => {
  const b = {
    rollupId: "rollup-a",
    batchIndex: 7,
    stateRoot: new Uint8Array(32).fill(1),
    prevStateRoot: new Uint8Array(32).fill(2),
    txCount: 5,
    dataHash: new Uint8Array(32).fill(3),
    proof: new Uint8Array([4, 5]),
    inboxEnd: 9,
  };
  it("matches the chain's content hash and commitment", () => {
    expect(bytesToHex(batchContentHash(b)).replace(/^0x/, "")).toBe(
      "bedb4f4babb5a99b197bcbf5fb7b8dfdc46c533b87ebdcbcd402084c073f6628",
    );
    expect(bytesToHex(batchRewardCommitment("qorechain-diana", b, "qor1committer")).replace(/^0x/, "")).toBe(
      "a8309e9baa68b6934e88eebc699a63f9e8b5e818f4e8bad1824c3d98fdf4c3a3",
    );
  });
  it("binds the committer", () => {
    expect(bytesToHex(batchRewardCommitment("qorechain-diana", b, "qor1other"))).not.toBe(
      bytesToHex(batchRewardCommitment("qorechain-diana", b, "qor1committer")),
    );
  });
  it("refuses a field longer than its length prefix instead of truncating it", () => {
    const long = "a".repeat(65536);
    expect(() => batchContentHash({ ...b, rollupId: long })).toThrow(RangeError);
    expect(() => batchRewardCommitment(long, b, "qor1committer")).toThrow(RangeError);
    expect(() => batchRewardCommitment("qorechain-diana", b, long)).toThrow(RangeError);
    // the longest field a 2-byte prefix can say is still accepted
    expect(() => batchContentHash({ ...b, rollupId: "a".repeat(65535) })).not.toThrow();
    // multi-byte characters count in bytes
    expect(() => batchContentHash({ ...b, rollupId: "\u00e9".repeat(32768) })).toThrow(RangeError);
  });
  it("refuses an integer its field cannot hold", () => {
    expect(() => batchContentHash({ ...b, batchIndex: -1 })).toThrow(RangeError);
    expect(() => batchContentHash({ ...b, txCount: 2n ** 64n } as unknown as typeof b)).toThrow(RangeError);
    expect(() => batchContentHash({ ...b, inboxEnd: 2n ** 64n - 1n } as unknown as typeof b)).not.toThrow();
  });
});

import { MsgSubmitBatch, MsgCommitBatchReward } from "../src/tx/codecs";
import { commitBatchRewardMsg } from "../src/tx/messages";

describe("v3.3.0 reward commit messages", () => {
  it("round-trips reward_to and MsgCommitBatchReward", () => {
    const sb = MsgSubmitBatch.fromPartial({ sequencer: "qor1s", rollupId: "rollup-a", batchIndex: 7n, rewardTo: "qor1committer" });
    expect(MsgSubmitBatch.decode(MsgSubmitBatch.encode(sb).finish()).rewardTo).toBe("qor1committer");
    const plain = MsgSubmitBatch.fromPartial({ sequencer: "qor1s", rollupId: "rollup-a" });
    expect(MsgSubmitBatch.encode(plain).finish().length).toBeGreaterThan(0);
    const msg = commitBatchRewardMsg({
      committer: "qor1committer",
      chainId: "qorechain-diana",
      batch: {
        sequencer: "qor1s", rollupId: "rollup-a", batchIndex: 7, stateRoot: new Uint8Array(32).fill(1),
        prevStateRoot: new Uint8Array(32).fill(2), txCount: 5, dataHash: new Uint8Array(32).fill(3),
        proof: new Uint8Array([4, 5]), inboxEnd: 9,
      } as never,
    });
    const v = msg.value as MsgCommitBatchReward;
    expect(Buffer.from(v.commitment).toString("hex")).toBe("a8309e9baa68b6934e88eebc699a63f9e8b5e818f4e8bad1824c3d98fdf4c3a3");
    const back = MsgCommitBatchReward.decode(MsgCommitBatchReward.encode(v).finish());
    expect(back.batchIndex).toBe(7n);
    expect(back.rollupId).toBe("rollup-a");
  });
});

import { MsgClaimBatchReward, MsgClaimBatchRewardResponse } from "../src/tx/codecs";
import { claimBatchRewardMsg } from "../src/tx/messages";
import { RDK_TYPES } from "../src/tx/registry";
import { mapBatchView, mapParamsView } from "../src/client/views";

describe("v3.3.0 batch reward claim", () => {
  it("builds and round-trips MsgClaimBatchReward", () => {
    const msg = claimBatchRewardMsg({ claimer: "qor1committer", rollupId: "rollup-a", batchIndex: 7 });
    expect(msg.typeUrl).toBe("/qorechain.rdk.v1.MsgClaimBatchReward");
    const v = msg.value as MsgClaimBatchReward;
    const bytes = MsgClaimBatchReward.encode(v).finish();
    // field 1 "qor1committer", field 2 "rollup-a", field 3 varint 7
    expect(Buffer.from(bytes).toString("hex")).toBe(
      "0a0d" + Buffer.from("qor1committer").toString("hex") + "1208" + Buffer.from("rollup-a").toString("hex") + "1807",
    );
    const back = MsgClaimBatchReward.decode(bytes);
    expect(back).toEqual({ claimer: "qor1committer", rollupId: "rollup-a", batchIndex: 7n });
    expect(MsgClaimBatchRewardResponse.decode(Uint8Array.from([0x08, 0x2a])).paid).toBe(42n);
    expect(RDK_TYPES.some(([url]) => url === "/qorechain.rdk.v1.MsgClaimBatchReward")).toBe(true);
  });
  it("reads reward_to and the commitment lifetime from the node", () => {
    expect(mapBatchView({ rollup_id: "r", reward_to: "qor1committer" } as never).rewardTo).toBe("qor1committer");
    expect(mapParamsView({ batch_reward_commit_ttl_blocks: "1200" } as never).batchRewardCommitTtlBlocks).toBe(1200);
    expect(mapParamsView({} as never).batchRewardCommitTtlBlocks).toBeUndefined();
  });
});
