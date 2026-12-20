# nft-rollup

A QoreChain NFT rollup starter: **optimistic settlement / dedicated sequencer /
Celestia DA / standard gas / CosmWasm VM**, built on
[`@qorechain/rdk`](https://github.com/qorechain/qorechain-rdk).

Optimistic settlement with a CosmWasm execution layer — a natural fit for NFT
collections and marketplaces that want low fees and smart-contract flexibility.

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
pnpm run submit-batch  # submit an optimistic batch
pnpm challenge       # check a batch; challenge it only if its root is provably wrong
```

## Operate

```sh
pnpm run doctor        # preflight: endpoints, network, config, signer, balance
pnpm run status        # rollup health: status, latest batch, challenge window
```

`pnpm run doctor` is a good first run — it verifies your `.env` is ready before you
`pnpm run create`. The standalone operator CLI `npx @qorechain/rdk-cli` (`qorollup`)
does the same checks plus `watch`, `pause`, `resume`, and `stop` for a live rollup.

## Celestia DA — planned, not yet available

This profile selects **Celestia** as its data-availability backend. Celestia DA
is **planned / not yet available on the network**: it is selectable in the
configuration, but the network does not yet serve it. Until it ships, post batch
data with the **native** DA backend.

`src/submit-batch.ts` guards the choice with `isDaBackendAvailable` /
`assertDaBackendAvailable`: `assertDaBackendAvailable("celestia")` throws a
clear "planned / not yet available" error today, while `"native"` passes. It
leaves the batch's `dataHash` empty, because no transaction posts a
data-availability blob to the chain yet and the chain refuses a native batch
that claims one.

## Optimistic challenge flow

Optimistic settlement carries the **`fraud`** proof system (enforced by the
compatibility matrix on `.validate()` / `.build()`). A submitted batch is
presumed valid and finalizes after its challenge window elapses, unless someone
disputes it:

1. `pnpm run submit-batch` posts a batch optimistically (no validity proof). Its
   state root is the chain's **canonical transition root** of the batch's
   inputs (`batchTransitionRoot`); any other root is provably fraudulent.
2. During the challenge window, `pnpm challenge` reads a batch from chain,
   recomputes that root under the binding the chain judges the batch by
   (`transitionRootVersionForBatch`), and only if the published root differs
   calls `tx.challengeBatch({ rollupId, batchIndex, proof })` with
   `fraudProof(prevStateRoot, canonicalRoot)` and a bond. A challenge against an
   honest batch is dismissed and its bond is forfeited, so it sends none.
3. Any account (chain v3.2.5) closes it with
   `tx.resolveChallenge({ rollupId, batchIndex, fraudUpheld })`; the chain checks
   the stored proof and refuses an assertion that does not match:
   - `fraudUpheld: true` rejects the batch and everything built on it, refunds
     the bond and pays a reward from the rollup's escrow;
   - `fraudUpheld: false` dismisses the challenge and the batch proceeds.

Set `QORE_BATCH_INDEX` to check a batch other than 0.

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
