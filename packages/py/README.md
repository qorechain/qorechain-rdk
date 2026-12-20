# qorechain-rdk (Python)

Python Rollup Development Kit for the QoreChain network.

**Status: Available.** This package mirrors the TypeScript RDK
(`@qorechain/rdk`) with idiomatic, type-hinted, snake_case Python — typed rollup
configuration with the compatibility matrix enforced, preset profiles, the
rollup and settlement-batch lifecycles, native data availability, transaction
signing and broadcast, and the read clients.

Surface (mirrors the TypeScript RDK modules):

- Typed rollup configuration and builder, with the settlement / sequencer /
  proof / DA / gas / VM compatibility matrix validated client-side.
- The five preset profiles: `defi`, `gaming`, `nft`, `enterprise`, `custom`.
- Exact denom conversion and creation-cost economics (integer math, no float).
- Binary-Merkle withdrawal-proof assembly for the bridge.
- Portable rollup manifests (save / share / reload).
- Account derivation from a BIP-39 mnemonic (BIP-44 `m/44'/118'/0'/0/0`,
  secp256k1, bech32 `qor`) and a SIGN_MODE_DIRECT signer.
- Hand-encoded protobuf codecs for the eight `rdk` messages, a full transaction
  builder, and broadcast via the REST `/cosmos/tx/v1beta1/txs` endpoint.
- Read clients: REST (LCD), the `qor_` JSON-RPC namespace, typed views, and the
  `RdkClient` facade — plus preflight ("doctor"), rollup health, event decoding,
  and a faucet helper. Live broadcast requires a reachable node endpoint; the
  HTTP transport is injectable for testing.

> **Post-quantum (hybrid) signing.** Both QoreChain networks require the hybrid
> post-quantum signature (ML-DSA-87 + secp256k1) on native-lane transactions.
> Give the tx client a PQC keypair and every transaction it signs is hybrid,
> built by the QoreChain Python SDK
> ([`qorechain-sdk`](https://github.com/qorechain/qorechain-sdk), `qorsdk`).
> Without one it signs classical-only (SIGN_MODE_DIRECT, secp256k1), and the
> networks refuse the transaction. Read paths, local transaction building, and
> settlement-receipt verification (which reads live chain state) need no PQC key.

```python
from qorrdk import create_rdk_client, pqc_keypair_from_env, signer_from_env

client = create_rdk_client(network="testnet")
signer = signer_from_env()  # QORE_OPERATOR_PRIVATE_KEY_HEX or QORE_MNEMONIC
# QORE_PQC_SEED_HEX (a 32-byte ML-DSA-87 seed) or QORE_MNEMONIC, checked
# against the key the chain holds for this account.
pqc = pqc_keypair_from_env(client, signer.address)
tx = client.connect_tx(
    signer,
    pqc_keypair=pqc.keypair,
    include_pqc_public_key=pqc.include_pqc_public_key,  # True: registers the key first
    sign_bytes_version="auto",  # or force "v1" / "v2"
)
tx.pause_rollup(rollup_id="my-rollup", reason="maintenance")
```

`pqc_keypair_from_env` (and `resolve_pqc_keypair(client, address, mnemonic)`)
pick the key the chain actually has registered for the account: the canonical
address-bound derivation (`shake256("qorechain:pqc:v1|" + address + "|" +
mnemonic)`) or the legacy one. An account with no key yet gets the canonical
key, and the client registers it (`MsgRegisterPQCKeyV2` with a proof of
possession, in a transaction of its own) before its first transaction: since
chain v3.2.3 a key carried in the signature extension is not registered on
first use. A key on
chain that neither derivation (nor `QORE_PQC_SEED_HEX`) produces is an error,
never a guess. With `sign_bytes_version="auto"` the client asks the network's
REST endpoint which hybrid sign-bytes form it verifies (`v1` / `v2`); a direct
`RdkTxClient(...)` takes the same `pqc_keypair`, `include_pqc_public_key` and
`sign_bytes_version` keyword arguments.

## 0.10.0 on chain v3.3.0

```sh
pip install "qorechain-rdk==0.10.0"   # imports as qorrdk
```

**Step 1: the account's post-quantum key.** An account with no key on chain
may send only its key registration, and from chain v3.3.0 the registration
(`MsgRegisterPQCKeyV2`) carries a proof of possession. Resolve the key from the
mnemonic as below; when the chain holds none yet, the client registers it,
with the proof, in a transaction of its own before your first transaction.
A key already on chain is used as it is.

**Fees.** The minimum gas price is 0.1 uqor per gas. When a call names no
fee, the client simulates the transaction on the node and uses the estimate
x 1.4 at that price; a refusal at simulation is returned with its code and
nothing is sent. Only when the node gives no estimate does it fall back to
200000 gas (20000 uqor), too little for most hybrid transactions (a deposit
uses about 250000 gas, a batch submission 700000 or more). The key
registration has a fixed fee: 600000 gas, 90000 uqor.

**Batch rewards (based rollups).** The commitment goes in an earlier block than the batch, for a batch index
from the next one up to 15 ahead, and it expires after
`batch_reward_commit_ttl_blocks` (read it from the params). The reward is paid
at finality.

```python
from qorrdk.tx.messages import commit_batch_reward_msg

tx.broadcast_messages([commit_batch_reward_msg(committer=tx.address, chain_id="qorechain-diana", batch=batch)])
batch.reward_to = tx.address
tx.submit_batch(batch)  # a later block
```

Refusals you may meet:

- **pqc 231**: the key registration's proof of possession is missing or does
  not verify. A missing proof is refused in CheckTx with no fee charged; an
  invalid proof that reaches a block costs the fee.
- **pqc 8**: the account has no post-quantum key yet, so it may send only its
  key registration.
- **pqc 20**: the account has a key, so every transaction needs the hybrid
  signature.
- **sdk 13**: the fee is below 0.1 uqor per gas (nothing is charged).

## What's new in 0.4.0

- **QCAI Rollup Copilot** — `get_rollup_advice` aggregates a live fee estimate,
  network recommendations, fraud investigations, RL-agent status, and
  plain-language suggestions for a rollup (best-effort; unreachable advisory
  services degrade to warnings).
- **Quantum-safe settlement receipts** — `build_settlement_receipt` /
  `verify_settlement_receipt`: a portable record that a settlement batch was
  anchored to the Main Chain under an ML-DSA-87 (Dilithium-5, FIPS-204)
  signature. A receipt is a **claim, not evidence** — every field in it comes
  from whoever handed it to you — so `verify_settlement_receipt` requires a
  `client` and re-reads the rollup's layer, the batch's state root, the anchor
  and the creator's registered key from **live chain state**; only then does it
  return `valid=True` with `mode="chain"`. There is no offline verification:
  without a client you get `mode="signature-only"`, which proves someone signed
  those bytes and is never `valid`. The ML-DSA-87 verification uses the
  [`qorechain-pqc`](https://github.com/qorechain) library.

```sh
pip install qorechain-rdk
```

> Install as `qorechain-rdk`; import as `qorrdk`.

```python
from qorrdk import presets, create_rdk_client, pqc_keypair_from_env, signer_from_env

# Build and validate a rollup configuration.
config = presets.defi("my-rollup").set(stake_amount_uqor="10000000000").build()

# Connect, sign hybrid, and broadcast (needs a reachable node endpoint).
client = create_rdk_client(network="testnet")
signer = signer_from_env()  # QORE_OPERATOR_PRIVATE_KEY_HEX or QORE_MNEMONIC
pqc = pqc_keypair_from_env(client, signer.address) if signer else None
if signer is not None and pqc is not None:
    tx = client.connect_tx(signer, pqc_keypair=pqc.keypair,
                           include_pqc_public_key=pqc.include_pqc_public_key)
    tx.create_rollup(rollup_id="my-rollup", profile="defi", vm_type="evm",
                     stake_amount="10000000000")
```
