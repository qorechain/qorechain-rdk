# Cross-language test fixtures

`golden.json` is generated from the reference TypeScript implementation
(`@qorechain/rdk`) and asserted against by the Python, Go, and Rust test suites
to guarantee cross-language parity (address derivation, message proto bytes,
denomination math, economics, and Merkle proofs).

The mnemonic and key in this file are the well-known public BIP-39 test vector
("abandon … about"). They are for tests only — never use them for real funds.

`v328.json` holds vectors for chain v3.2.8 features, produced from the chain's
own definitions rather than from this kit: inbox accumulator and range
commitments and a private-rollup envelope (ML-KEM-1024, deterministic test
randomness: byte `i` of the stream is byte `i mod 32` of
`SHA-256("qorechain-rdk-test-rand" || be64(i / 32))`), the proto bytes of the
new and extended `rdk` messages, and BLS12-381 scalar canonical-input cases.
The ML-KEM keys are derived from public test seeds; never use them for real data.

`key-structure-v2.json` holds the chain's key structure rule verdicts
(versions 1 and 2, and the trivial forgery bytes) for 31 keys, computed by the
chain's own functions. Copies sit next to each language's tests.

`v330client.json` holds the client vectors for chain v3.3.0 support: batch
reward commitments and the reward message bytes (the `core_vector` case is the
chain's own commitment vector), reward shares, the post-quantum key structure
rule behind pqc code 230 (every key in it was judged by the chain's own rule),
default fees at the 0.1 uqor per gas minimum, refusal texts from fee
simulation with the code each decodes to, and rollup creation burn events with
and without `rollup_id`. The keys are derived from public test seeds or edited
by hand to sit on the rule's boundaries; never use them for real data. Copies
live beside each language's tests (`go/testdata`, `py/tests`, `rust/tests`,
`jvm/src/test/resources`).
