# custom-rollup

A QoreChain custom rollup starter: **fully overridable** — defaults to
**optimistic settlement / dedicated sequencer / native DA / standard gas / EVM**,
built on [`@qorechain/rdk`](https://github.com/qorechain/qorechain-rdk).

Use this template when none of the named profiles (defi, gaming, nft, enterprise)
fit and you want to assemble a configuration field by field.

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
- `proofSystem` — `fraud` | `snark` | `none` (`stark` is paused on the network)
- `gasModel` — `standard` | `eip1559` | `flat` | `subsidized`
- `vmType` — `evm` | `cosmwasm` | `svm` | `custom`
- `blockTimeMs` — target block time in milliseconds
- `maxTxPerBlock` — maximum transactions per rollup block
- `executionVm` — `qledger-v1` or empty; every new optimistic rollup needs `qledger-v1`
- `sequencing` — `based` or empty; `qledger-v1` rollups must be `based`

## The compatibility matrix

`.validate()` (run in `src/create.ts` before submitting) enforces the settlement
→ proof-system matrix. Choose a `settlement` and a matching `proofSystem`:

| settlement   | allowed proofSystem | extra constraint              |
| ------------ | ------------------- | ----------------------------- |
| `optimistic` | `fraud`             | `executionVm: "qledger-v1"`, `sequencing: "based"` |
| `zk`         | `snark`             | (`stark` is paused on the network) |
| `based`      | `none`              | requires the based sequencer  |
| `sovereign`  | `none`              | —                             |

A mismatch throws a `RollupConfigError` describing exactly what to fix. The
default config (optimistic + fraud) submits batches with a fraud proof; if you
switch to `based`/`sovereign`, drop the proof in `src/submit-batch.ts`, and for
`zk` supply a SNARK proof instead. A zk batch's public inputs must be
canonical BLS12-381 scalars: see `zkPublicInputErrors` and `toCanonicalScalar`.

The default config is a qledger-v1 rollup: the chain re-executes a challenged
batch, and anyone holding a submitter bond (`bondRollupSubmitter`) may submit
batches of up to 64 inbox entries. Users post with `postRollupData` and deposit
with `depositToRollup`; each batch sets `inboxEnd` and carries the inbox range
commitment (`RestClient.getInbox`) as `dataHash`.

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
