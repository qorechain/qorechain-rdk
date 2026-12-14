import { describe, expect, it } from "vitest";
import fixture from "../../_fixtures/v330client.json";
import v2Raw from "../../_fixtures/key-structure-v2.json";
import { sha256 } from "@noble/hashes/sha2";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const v2 = v2Raw as { probeMessage: string; vectors: Array<Record<string, any>> };
import {
  batchContentHash,
  batchRewardCommitment,
  batchRewardShare,
  expectedBatchReward,
  commitBatchRewardMsg,
  claimBatchRewardMsg,
  submitBatchMsg,
  createRdkRegistry,
  decodeSimulateError,
  isWeakMlDsaPublicKey,
  isWeakMlKemPublicKey,
  isWeakMlDsaPublicKeyV1,
  isWeakMlKemPublicKeyV1,
  trivialForgeryMlDsa87,
  trivialForgeryVerifiesMlDsa87,
  KEY_STRUCTURE_PROBE_MESSAGE,
  minimumFeeAmount,
  parseRollupCreationBurns,
  checkBeforeResend,
  hexToBytes,
  bytesToHex,
  registerKemKeyMsg,
} from "../src";

const batchOf = (b: Record<string, string>) => ({
  rollupId: b.rollupId,
  batchIndex: BigInt(b.batchIndex),
  stateRoot: hexToBytes(b.stateRoot),
  prevStateRoot: hexToBytes(b.prevStateRoot),
  txCount: BigInt(b.txCount),
  dataHash: hexToBytes(b.dataHash),
  proof: hexToBytes(b.proof),
  withdrawalsRoot: hexToBytes(b.withdrawalsRoot),
  anchorSignature: hexToBytes(b.anchorSignature),
  validatorSetHash: hexToBytes(b.validatorSetHash),
  inboxEnd: BigInt(b.inboxEnd),
});

describe("v3.3.0 client vectors (shared with every language)", () => {
  it("reward commitments", () => {
    for (const c of fixture.rewardCommitments) {
      const b = batchOf(c.batch);
      expect(bytesToHex(batchContentHash(b))).toBe(c.contentHash);
      expect(bytesToHex(batchRewardCommitment(c.chainId, b, c.committer))).toBe(c.commitment);
    }
  });

  it("reward message bytes", () => {
    const reg = createRdkRegistry();
    const enc = (m: { typeUrl: string; value: unknown }) => bytesToHex(reg.encode(m as never));
    const m = fixture.messages;
    const core = fixture.rewardCommitments[0];
    expect(enc(commitBatchRewardMsg({ committer: core.committer, chainId: core.chainId, batch: batchOf(core.batch) }))).toBe(m.MsgCommitBatchReward.bytes);
    expect(enc(claimBatchRewardMsg({ claimer: m.MsgClaimBatchReward.claimer, rollupId: m.MsgClaimBatchReward.rollupId, batchIndex: BigInt(m.MsgClaimBatchReward.batchIndex) }))).toBe(m.MsgClaimBatchReward.bytes);
    for (const v of [m.MsgSubmitBatchRewardTo, m.MsgSubmitBatchNoRewardTo]) {
      const i = v.input;
      const msg = submitBatchMsg({
        sequencer: i.creator,
        rollupId: i.rollupId,
        batchIndex: BigInt(i.batchIndex),
        stateRoot: hexToBytes(i.stateRoot),
        prevStateRoot: hexToBytes(i.prevStateRoot),
        txCount: BigInt(i.txCount),
        dataHash: hexToBytes(i.dataHash),
        proof: hexToBytes(i.proof),
        inboxEnd: BigInt(i.inboxEnd),
        rewardTo: i.rewardTo,
      } as never);
      expect(enc(msg)).toBe(v.bytes);
    }
  });

  it("reward shares and expected reward", () => {
    for (const s of fixture.shares) expect(batchRewardShare(BigInt(s.fee), s.bps).toString()).toBe(s.share);
    const e = fixture.expectedReward;
    expect(expectedBatchReward(e.posts, e.bps, { feePerByte: e.feePerByte }).toString()).toBe(e.reward);
  });

  it("key structure rule", () => {
    for (const k of fixture.keyStructure) {
      const pk = hexToBytes(k.publicKey);
      const weak = k.algo === "mlkem1024" ? isWeakMlKemPublicKeyV1(pk) : isWeakMlDsaPublicKeyV1(pk);
      expect(weak, k.name).toBe(k.weak);
    }
    const weakKem = fixture.keyStructure.find((k) => k.algo === "mlkem1024" && k.weak)!;
    expect(() => registerKemKeyMsg({ sender: "qor1x", publicKey: hexToBytes(weakKem.publicKey) })).toThrow(/no post-quantum protection/);
  });

  it("key structure rule v2 (the chain's own verdicts)", () => {
    expect(new TextDecoder().decode(KEY_STRUCTURE_PROBE_MESSAGE)).toBe(v2.probeMessage);
    for (const v of v2.vectors) {
      const pk = hexToBytes(v.PublicKey);
      const kem = v.Algorithm === "ML-KEM-1024";
      expect(kem ? isWeakMlKemPublicKeyV1(pk) : isWeakMlDsaPublicKeyV1(pk), v.Name).toBe(String(v.WeakV1) === "True" || v.WeakV1 === true);
      expect(kem ? isWeakMlKemPublicKey(pk) : isWeakMlDsaPublicKey(pk), v.Name).toBe(String(v.WeakV2) === "True" || v.WeakV2 === true);
      if (v.ProbeForgerySha256 !== undefined) {
        expect(bytesToHex(sha256(trivialForgeryMlDsa87(pk, KEY_STRUCTURE_PROBE_MESSAGE))), v.Name).toBe(v.ProbeForgerySha256);
        expect(trivialForgeryVerifiesMlDsa87(pk), v.Name).toBe(String(v.ProbeForgeryVerifies) === "True" || v.ProbeForgeryVerifies === true);
      }
    }
  });

  it("default fees", () => {
    for (const f of fixture.fees) expect(minimumFeeAmount(f.gas).toString()).toBe(f.fee);
  });

  it("simulate refusals", () => {
    for (const c of fixture.simulateErrors) {
      const d = decodeSimulateError(c.text);
      expect([d.codespace, d.code, d.kind, d.detail], c.text).toEqual([c.codespace, c.code, c.kind, c.detail]);
    }
  });

  it("creation burn events, with and without rollup_id", () => {
    for (const c of fixture.burnEvents) expect(parseRollupCreationBurns(c.events), c.name).toEqual(c.burns);
  });

  it("resend check", async () => {
    const lookup = (found: boolean, seq: bigint) => ({
      findTx: async () => (found ? { code: 0, height: 9 } : null),
      currentSequence: async () => seq,
    });
    expect((await checkBeforeResend(lookup(true, 6n), { address: "a", txHash: "AB", signedSequence: 5 })).status).toBe("included");
    expect((await checkBeforeResend(lookup(false, 6n), { address: "a", txHash: "AB", signedSequence: 5 })).status).toBe("sequence_used");
    expect((await checkBeforeResend(lookup(false, 5n), { address: "a", txHash: "AB", signedSequence: 5 })).status).toBe("safe_to_resend");
    expect((await checkBeforeResend(lookup(false, 5n), { address: "a", txHash: "AB" })).status).toBe("unknown");
  });
});
