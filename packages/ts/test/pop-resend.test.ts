import { describe, expect, it } from "vitest";
import {
  RdkTxClient,
  BroadcastUncertainError,
  directSignerFromPrivateKey,
  generatePqcKeypair,
  bytesToHex,
} from "../src/index";

function transport(firstCode: number, opts: { codespace?: string; timeout?: boolean } = {}) {
  let n = 0;
  const sent: number[] = [];
  return {
    sent,
    client: {
      async signAndBroadcast() {
        if (opts.timeout) throw Object.assign(new Error("Transaction with ID ABCD was submitted but was not yet found on the chain"), { name: "TimeoutError", txId: "abcd" });
        return { code: 0, transactionHash: "C", height: 1 } as never;
      },
      async simulate() {
        return 100000;
      },
      async getChainId() {
        return "qorechain-diana";
      },
      async getSequence() {
        return { accountNumber: 1, sequence: 3 };
      },
      async getTx() {
        return null;
      },
      async broadcastTx() {
        n++;
        sent.push(n);
        if (opts.timeout && n >= 1) throw Object.assign(new Error("timed out waiting for tx"), { name: "TimeoutError", txId: "beef" });
        const code = n === 1 ? firstCode : 0;
        return { code, codespace: opts.codespace ?? (code ? "pqc" : ""), transactionHash: `H${n}`, height: 5, rawLog: code ? "refused" : "ok", gasUsed: 1n, gasWanted: 1n };
      },
      async broadcastTxSync() {
        return "S";
      },
    },
  };
}

const signer = () => directSignerFromPrivateKey(new Uint8Array(32).fill(7), "qor");

describe("post-quantum registration and safe resend", () => {
  it("refuses to go on when another key is already registered", async () => {
    const t = transport(7);
    const s = await signer();
    const [acct] = await s.getAccounts();
    const kp = generatePqcKeypair(new Uint8Array(32).fill(1));
    const other = generatePqcKeypair(new Uint8Array(32).fill(2));
    const fetch = async () =>
      new Response(JSON.stringify({ account: { public_key: Buffer.from(other.publicKey).toString("base64") } }), { status: 200 });
    const orig = globalThis.fetch;
    globalThis.fetch = fetch as typeof globalThis.fetch;
    try {
      const rdk = RdkTxClient.fromClient(t.client as never, acct.address, {
        signer: s,
        pqcKeypair: kp,
        includePqcPublicKey: true,
        signBytesVersion: "v2",
        rest: "http://rest.invalid",
      });
      await expect(rdk.stopRollup({ rollupId: "r-1" } as never, { fee: 200000 })).rejects.toThrow(/different post-quantum key.*MsgRotatePQCKey/s);
    } finally {
      globalThis.fetch = orig;
    }
    expect(bytesToHex(kp.publicKey)).not.toBe(bytesToHex(other.publicKey));
  });

  it("goes on when the registered key is this key", async () => {
    const t = transport(7);
    const s = await signer();
    const [acct] = await s.getAccounts();
    const kp = generatePqcKeypair(new Uint8Array(32).fill(1));
    const orig = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ account: { public_key: Buffer.from(kp.publicKey).toString("base64") } }), { status: 200 })) as typeof globalThis.fetch;
    try {
      const rdk = RdkTxClient.fromClient(t.client as never, acct.address, {
        signer: s,
        pqcKeypair: kp,
        includePqcPublicKey: true,
        signBytesVersion: "v2",
        rest: "http://rest.invalid",
      });
      const res = await rdk.stopRollup({ rollupId: "r-1" } as never, { fee: 200000 });
      expect(res.code).toBe(0);
      expect(t.sent).toEqual([1, 2]);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("explains a refused proof of possession and does not retry", async () => {
    const t = transport(231);
    const s = await signer();
    const [acct] = await s.getAccounts();
    const rdk = RdkTxClient.fromClient(t.client as never, acct.address, {
      signer: s,
      pqcKeypair: generatePqcKeypair(new Uint8Array(32).fill(1)),
      includePqcPublicKey: true,
      signBytesVersion: "v2",
    });
    await expect(rdk.stopRollup({ rollupId: "r-1" } as never, { fee: 200000 })).rejects.toThrow(/is missing or does not verify.*A missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee\..*do not retry in a loop/s);
    expect(t.sent).toEqual([1]);
  });

  it("a timed-out hybrid broadcast carries its hash and sequence, and the check says whether to resend", async () => {
    const t = transport(0, { timeout: true });
    const s = await signer();
    const [acct] = await s.getAccounts();
    const rdk = RdkTxClient.fromClient(t.client as never, acct.address, {
      signer: s,
      pqcKeypair: generatePqcKeypair(new Uint8Array(32).fill(1)),
      signBytesVersion: "v2",
    });
    const err = await rdk.stopRollup({ rollupId: "r-1" } as never, { fee: 200000 }).catch((e) => e);
    expect(err).toBeInstanceOf(BroadcastUncertainError);
    expect(err.txHash).toBe("BEEF");
    expect(err.signedSequence).toBe(3n);
    expect((await rdk.checkBeforeResend(err)).status).toBe("safe_to_resend");
  });

  it("a timed-out classical broadcast is wrapped too", async () => {
    const t = transport(0, { timeout: true });
    const rdk = RdkTxClient.fromClient(t.client as never, "qor1me");
    const err = await rdk.stopRollup({ rollupId: "r-1" } as never, { fee: 200000 }).catch((e) => e);
    expect(err).toBeInstanceOf(BroadcastUncertainError);
    expect(err.txHash).toBe("ABCD");
    expect(err.signedSequence).toBe(3n);
  });
});
