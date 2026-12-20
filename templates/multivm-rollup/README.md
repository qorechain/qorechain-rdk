# multivm-rollup

A QoreChain **multi-VM** rollup starter: an **EVM** rollup that calls into
**QoreChain Native** contracts through QoreChain's cross-VM precompile, built on
[`@qorechain/rdk`](https://github.com/qorechain/qorechain-rdk).

Use this template when your app runs Solidity on the rollup but needs to invoke
existing QoreChain Native (Wasm) contracts on the network — for example reusing a QoreChain Native (Wasm)
oracle, token, or registry from EVM code.

## Multi-VM at a glance

- Execution VM: **EVM** (Solidity).
- Cross-VM bridge: the **EVM→QoreChain Native** precompile at
  `0x0000000000000000000000000000000000000901`, called as
  `executeCrossVMCall(uint8 targetVM, string targetContract, bytes payload)`
  with `targetVM = 1` for QoreChain Native. From chain v3.3.0 a contract that
  must be called back while its call runs (a swap or flash-loan callback) uses
  `executeCrossVMCallWithCallback` (selector `0xe152b7a0`, same arguments) and
  must be written to be reentered; set `QORE_CROSSVM_CALLBACK=1` for the script
  to encode it. Never set bit 0x80 on `targetVM`: the chain refuses it.
- `src/crossvm-call.ts` checks that the call can reach its target (precompile
  active, bridge enabled, target allowlisted), then encodes the calldata with the
  RDK's `encodeCrossVmCalldata`; `contracts/CrossVmCaller.sol` is the equivalent
  on-chain call. (EVM↔QoreChain Native only — SVM is separate.)

> **Status: the precompile is not active on mainnet.** It is built into v3.3.0
> and opens on mainnet step by step through governance: it runs only once
> governance lists its address in the EVM parameter `active_static_precompiles`,
> and it reaches only targets governance has allowlisted in the cross-VM
> parameter `bridge_allowed_targets` (served at `/qorechain/crossvm/v1/params`
> from chain v3.2.5). On testnet it is listed and a few targets are allowlisted.
> Check the live state for your target any time:
>
> ```ts
> import { crossVmTargetReady } from "@qorechain/rdk";
> const status = await crossVmTargetReady("https://api-testnet.qore.host", "qor1…");
> ```

**What the call looks like from chain v3.2.5.** The precompile answers only
`executeCrossVMCall(uint8 targetVM, string targetContract, bytes payload) returns (bytes)`
with `targetVM = 1`, as a plain `CALL` with no value. It ABI-encodes the Native
contract's response, so decode it with `abi.decode(ret, (bytes))`
(`decodeCrossVmResult` off chain); a refusal reverts with `Error(string)`
(`decodeRevertReason`). The Native contract sees the calling contract, as its
`qor1` address, as the sender, not `tx.origin`.

**Why the length check matters.** While the precompile is inactive, its
address has no code, and a call to it *succeeds* with empty return data, so a
`success` check alone reports a cross-VM call that never happened. An active
v3.2.5 precompile always returns at least 64 bytes, so `CrossVmCaller.sol`
requires that, turning an inactive precompile into a revert instead of a silent
no-op, and passes the chain's refusal reason through.

**EVM authorisation windows.** If your EVM transactions run under an
authorisation window, `native_only: true` refuses any calldata, a cross-VM call
included. From chain v3.2.3 a non-empty `allowed_targets` must list the
precompile's address, and from chain v3.2.8 every window must: a call to
`0x0901` is refused unless the live window lists it.

Run the cross-VM check and encoder:

```sh
npm run crossvm-call
```

## Prerequisites

- Node.js >= 20.
- A funded operator account on your target network (creating a rollup requires a
  stake and burns a small percentage on creation — the `create` script prints the
  live amounts before submitting).
- Node endpoint URLs.

## Setup

```sh
pnpm install        # or npm install / yarn
cp .env.example .env
```

Edit `.env`: set `QORE_NETWORK`, the `QORE_*_URL` endpoints, and your operator key
(`QORE_OPERATOR_PRIVATE_KEY_HEX` or `QORE_MNEMONIC`). Never commit `.env`.

## Key registration and fees (chain v3.3.0)

- **First transaction.** `src/signer.ts` resolves the operator's post-quantum
  key from `QORE_MNEMONIC` (or `QORE_PQC_SEED_HEX`). When the chain holds no key
  for the account yet, the RDK first sends `MsgRegisterPQCKeyV2` with the key's
  proof of possession, in a transaction of its own (600000 gas, 90000 uqor),
  then your transaction. An account with no key may send nothing else (pqc 8);
  an account with a key must sign hybrid (pqc 20).
- **pqc 231.** The registration's proof of possession is missing or does not
  verify. A missing proof is refused in CheckTx with no fee charged; an invalid
  proof that reaches a block costs the fee. Update `@qorechain/rdk` and send it
  once more; do not retry in a loop.
- **Fees.** Transactions are priced `"auto"`: simulated, then charged at
  `QORE_GAS_PRICE` (default `0.15uqor`; the networks refuse less than
  `0.1uqor` per gas, sdk 13).

## Scripts

```sh
pnpm run create        # validate the config, show the cost, and create the rollup
pnpm run query-status  # read the rollup config and its latest settlement batch
pnpm run submit-batch  # submit a batch with a fraud proof
```

## Operate

```sh
pnpm run doctor        # preflight: endpoints, network, config, signer, balance
pnpm run status        # rollup health: status, latest batch, challenge window
```

`pnpm run doctor` is a good first run — it verifies your `.env` is ready before you
`pnpm run create`. The standalone operator CLI `npx @qorechain/rdk-cli` (`qorollup`)
does the same checks plus `watch`, `pause`, `resume`, and `stop` for a live rollup.

## Configuring the rollup

`rollup.config.ts` uses `presets.custom({ rollupId }).set({ ... })` and documents
every overridable field inline:

- `settlement` — `optimistic` | `zk` | `based` | `sovereign`
- `sequencer` — `dedicated` | `shared` | `based`
- `da` — `native` | `celestia` | `both` (celestia is planned / not yet active)
- `proofSystem` — `fraud` | `snark` | `stark` | `none`
- `gasModel` — `standard` | `eip1559` | `flat` | `subsidized`
- `vmType` — `evm` | `native` | `svm` | `custom`
- `blockTimeMs` — target block time in milliseconds
- `maxTxPerBlock` — maximum transactions per rollup block

## The compatibility matrix

`.validate()` (run in `src/create.ts` before submitting) enforces the settlement
→ proof-system matrix. Choose a `settlement` and a matching `proofSystem`:

| settlement   | allowed proofSystem | extra constraint              |
| ------------ | ------------------- | ----------------------------- |
| `optimistic` | `fraud`             | —                             |
| `zk`         | `snark` \| `stark`  | —                             |
| `based`      | `none`              | requires the based sequencer  |
| `sovereign`  | `none`              | —                             |

A mismatch throws a `RollupConfigError` describing exactly what to fix. The
default config (optimistic + fraud) submits batches with a fraud proof; if you
switch to `based`/`sovereign`, drop the proof in `src/submit-batch.ts`, and for
`zk` supply a SNARK/STARK proof instead.

## Quantum-safe signing

Both QoreChain networks require a **hybrid** signature on native-lane
transactions — an ML-DSA-87 (Dilithium-5) signature alongside the classical
secp256k1 one — and refuse a classical-only transaction. Every script here
connects through `connectOperator()` in `src/signer.ts`, which signs hybrid.

You do not configure the post-quantum key directly in most cases:

- **With `QORE_MNEMONIC`**, the RDK derives the key for you. A mnemonic can
  yield two post-quantum keys (canonical and legacy), and a wallet may have
  registered either; the RDK reads which one your account holds on chain and
  uses that. An account with no key yet registers the canonical one on its first
  transaction.
- **With `QORE_OPERATOR_PRIVATE_KEY_HEX`**, there is no mnemonic to derive
  from, so also set `QORE_PQC_SEED_HEX` to your 32-byte ML-DSA-87 seed.

Either way the key is checked against the chain before anything is signed: if
your account holds a different post-quantum key, the script stops with a clear
error instead of paying for a transaction that would be refused.
