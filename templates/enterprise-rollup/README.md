# enterprise-rollup

A QoreChain enterprise rollup starter: **based settlement / based sequencer /
native DA / subsidized gas / EVM**, built on
[`@qorechain/rdk`](https://github.com/qorechain/qorechain-rdk).

Permissioned-friendly, with **subsidized gas** so end users pay ~nothing (the
operator absorbs fees), running an EVM execution layer at up to **20,000
tx/block**. Based sequencing means host-chain proposers include the rollup's
batches directly — no dedicated sequencer to run, no separate proving step.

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
- **Batch rewards (based rollups).** Part of every post's data fee is held for
  the batch that consumes it. To be paid, commit to the exact batch in an
  earlier block, then submit it naming yourself:

  ```ts
  await tx.commitBatchReward({ batch });                  // block N
  await tx.submitBatch({ ...batch, rewardTo: tx.address }); // block N+1 or later
  ```

  The commitment is for a batch index from the next one up to 15 ahead and
  expires after `batch_reward_commit_ttl_blocks` (read it from the params). The
  reward is paid when the batch finalizes.

## Scripts

```sh
pnpm run create        # validate the config, show the cost, and create the rollup
pnpm run query-status  # read the rollup config and its latest settlement batch
pnpm run submit-batch  # submit a batch (no proof)
```

## Operate

```sh
pnpm run doctor        # preflight: endpoints, network, config, signer, balance
pnpm run status        # rollup health: status, latest batch, challenge window
```

`pnpm run doctor` is a good first run — it verifies your `.env` is ready before you
`pnpm run create`. The standalone operator CLI `npx @qorechain/rdk-cli` (`qorollup`)
does the same checks plus `watch`, `pause`, `resume`, and `stop` for a live rollup.

## Based settlement — no proof system

The enterprise profile settles via the **based** paradigm, whose proof system is
`none`. Host-chain proposers include the rollup's batches directly, so a
settlement batch is submitted **without** a `proof` field — there is no
SNARK/STARK or fraud proof to generate. `src/submit-batch.ts` shows the flow:
`tx.submitBatch(...)` with the batch roots only. It leaves `dataHash` empty: no
transaction posts a data-availability blob to the chain yet, so the chain
refuses a batch that claims one.

The compatibility matrix (enforced on `.validate()` / `.build()`) requires based
settlement to use the `none` proof system and the based sequencer mode.

## Subsidized gas

The `subsidized` gas model lets the operator cover execution fees so end users
pay ~nothing — useful for permissioned and consumer-facing enterprise
deployments where a smooth, gas-free UX matters.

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
