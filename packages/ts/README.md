# @qorechain/rdk

Official TypeScript Rollup Development Kit for launching and operating
application-specific rollups (app-chains) on the QoreChain network — a
quantum-safe Layer 1.

The RDK is a client/operator toolkit: it drives the on-chain `rdk` module over
public RPC / REST / gRPC / JSON-RPC. It depends on
[`@qorechain/sdk`](https://github.com/qorechain/qorechain-sdk) for accounts,
quantum-safe signing, and transport.

> Published at v0.8.0 — `npm i @qorechain/rdk`.

## What's new in 0.4.0

- **QCAI Rollup Copilot** — `getRollupAdvice` aggregates a live fee estimate,
  network recommendations, fraud investigations, RL-agent status, and
  plain-language suggestions (best-effort; unreachable services degrade to
  warnings).
- **Quantum-safe settlement receipts** — `buildSettlementReceipt` /
  `verifySettlementReceipt`: a portable receipt proving a settlement batch was
  anchored to the Main Chain under an ML-DSA-87 (Dilithium-5, FIPS-204)
  signature, verified against live chain state.
- **Multi-VM tooling** — `encodeCrossVmCalldata`, `functionSelector`, and the
  `CROSS_VM_PRECOMPILE` address for EVM → CosmWasm cross-VM calls.
- **Watchtower** — `watchBatches`, an auto-challenger framework for optimistic
  rollups (you supply the validity predicate; wire `onInvalid` to a challenge).

## Install

```sh
npm install @qorechain/rdk
```

## What it does

- **Configure** a rollup with a typed, validated `RollupConfig` — settlement
  paradigm, sequencer mode, data availability backend, proof system, gas model,
  VM type, block time, and limits — with the compatibility matrix enforced
  before anything is submitted.
- **Start from a preset** (`defi`, `gaming`, `nft`, `enterprise`, `custom`) and
  override field by field, or get a QCAI-assisted suggestion from a
  plain-language description of your app.
- **Manage the lifecycle** — create, pause, resume, and stop rollups, with
  client-side state-machine guards.
- **Submit settlement batches** and assemble proof payloads for each settlement
  path (on-chain verification gates finalization).
- **Submit and query native data-availability blobs**.
- **Read** rollup and batch status, list rollups, and module parameters over
  REST, gRPC, and the `qor_` JSON-RPC namespace.

## Signing

The tx client signs with any `@cosmjs` `OfflineSigner`. QoreChain's native lane,
however, requires a **hybrid** signature — ML-DSA-87 (Dilithium-5) alongside the
classical secp256k1 one — on mainnet (`qorechain-vladi`) and, since chain
v3.1.98, on testnet (`qorechain-diana`) as well. A classical-only transaction is
rejected there.

**This package signs hybrid when you pass `pqcKeypair`:**

```ts
const tx = await rdk.connectTx(signer, {
  gasPrice: "0.15uqor",
  pqcKeypair, // ML-DSA-87 keypair → every tx is signed hybrid
});
```

The signer must be a direct signer (SIGN_MODE_DIRECT), and the PQC key must
already be registered on chain unless you set `includePqcPublicKey: true`: the
client then registers it first, with `MsgRegisterPQCKeyV2` and the key's proof
of possession, in a transaction of its own (600000 gas, 90000 uqor).
`pqcKeypairFromEnv(rdk, address)` resolves the key and sets that flag for you.
Fees default to `"auto"`: the transaction is simulated and priced at the
`gasPrice` given on connect (default and minimum `0.1uqor`), with the hybrid
signature's size added. `connectTx` also
supplies `rest` from the network preset, which the default
`signBytesVersion: "auto"` needs. `"auto"` recognises both plan names the v2
sign-bytes shipped under, so `"v1"` / `"v2"` are needed only for a custom
network.

> From 0.8.0 the Python, Go, Rust and Java RDK clients sign hybrid too, and
> produce the same bytes as this package for the same input.

## 0.10.0 on chain v3.3.0

```sh
npm install @qorechain/rdk@0.10.0
```

1. **Register the key first.** Resolve it with `pqcKeypairFromEnv` and pass
   `includePqcPublicKey`; the client sends the registration with its proof of
   possession before your first transaction.
2. **Fees.** `"auto"` by default; the minimum gas price is 0.1 uqor per gas.
3. **Batch rewards (based rollups).** `tx.commitBatchReward({ batch })` in an
   earlier block, then `tx.submitBatch({ ...batch, rewardTo: tx.address })`.
   The commitment is for a batch index from the next one up to 15 ahead and
   expires after `batch_reward_commit_ttl_blocks` (from `rdk.params()`).
4. **Refusals.** pqc 231: the registration's proof of possession is missing or
   does not verify. A missing proof is refused in CheckTx with no fee charged;
   an invalid proof that reaches a block costs the fee. pqc 8: no key yet, only
   the registration may be sent. pqc 20: the account has a key, so the hybrid
   signature is required. sdk 13: fee below 0.1 uqor per gas.

## Network reference

- Mainnet chain id: `qorechain-vladi` (live).
- Testnet chain id: `qorechain-diana` (live). The RDK defaults to testnet.
- Token: `QOR` / `uqor` (10^6 base units per QOR).

## License

Apache-2.0
