/**
 * `@qorechain/rdk` public API.
 *
 * The Rollup Development Kit drives the on-chain `rdk` module on the QoreChain
 * network: rollup configuration and creation, the rollup and settlement-batch
 * lifecycles, native data availability, and the read surface (REST, gRPC, and
 * the `qor_` JSON-RPC namespace), plus a QCAI-assisted profile recommendation.
 *
 * The exports below are the deliberate, supported surface. Internal helpers are
 * not exported.
 */

/** RDK package version. */
export const VERSION = "0.10.0";

// Network and module constants (documented defaults; read live values from the chain).
export * from "./constants";

// Configuration: enums, types, networks, the compatibility matrix, validation, and the builder.
export * from "./config/enums";
export * from "./config/types";
export * from "./config/networks";
export * from "./config/matrix";
export * from "./config/validate";
export { RollupConfigError } from "./config/errors";
export { RollupConfigBuilder } from "./config/builder";

// Preset profiles.
export { presets, PRESET_DEFAULTS } from "./presets";

// Utilities: denom conversion, creation-cost economics, and address/byte encoding.
export * from "./utils/denom";
export * from "./utils/economics";
export * from "./utils/bech32";
export * from "./utils/bytes";
export * from "./utils/qorehash";

// Transactions: the rdk registry, friendly message builders, and the tx client.
export { RDK_TYPES, createRdkRegistry } from "./tx/registry";
export * from "./tx/messages";
export {
  RdkTxClient,
  SimulateRefusedError,
  anchorSignBytesForBatch,
  type TxFee,
  type TxOptions,
  type RdkTxClientConnectOptions,
  type HybridSigningOptions,
  type SignAndBroadcastCapable,
  type HybridTxCapable,
} from "./tx/client";
// Fees at the networks' minimum gas price, and safe resending after a timeout or halt.
export * from "./tx/fees";
export * from "./tx/resend";

// Hybrid (post-quantum) sign-bytes helpers, re-exported from @qorechain/sdk for
// operators who need to inspect or override what the `"auto"` lookup resolves.
export {
  resolveSignBytesVersion,
  isHybridSignBytesRejection,
  type SignBytesVersionOption,
} from "@qorechain/sdk";

// Client-side copies of chain rules (id grammar, withdrawal checks), so a
// transaction the chain would refuse is caught before a fee is paid.
export * from "./rules";
// The canonical batch transition root the chain judges optimistic batches by,
// and the fraud-proof layout its verifier reads.
export * from "./transition";
// Readable names for the rdk module's refusals.
export * from "./errors";

// Chain v3.2.8: canonical ZK public inputs, the rollup inbox, private-rollup envelopes.
export * from "./zk";
export * from "./inbox";
export * from "./privpost";
export * from "./qledger";
export * from "./rewards";
// Post-quantum key checks run before a key is registered or sealed to.
export * from "./pqckeys";

// Lifecycle: rollup/batch state-machine awareness and challenge-window math.
export * from "./lifecycle/state-machine";

// Data availability: native blob assembly and the Celestia "planned" guard.
export * from "./da/native";

// Events: typed decoding of the rdk module's events.
export * from "./events/decode";

// Read clients: REST, the qor_ JSON-RPC namespace, typed views, and the facade.
export * from "./client/http";
export * from "./client/views";
export { RestClient, RestError, isRestNotFound, type RestClientOptions } from "./client/rest";
export { QorClient, type QorClientOptions } from "./client/jsonrpc";
export {
  RdkClient,
  createRdkClient,
  type CreateRdkClientOptions,
} from "./client/rdk-client";

// QCAI-assisted profile suggestion.
export { suggestProfile, type ProfileSuggestion } from "./profiles/suggest";

// Accounts & signing (built on @qorechain/sdk; includes quantum-safe signers).
export * from "./accounts";

// Mock tx backend for offline learning/testing, and gas simulation.
export { MockTxClient, type MockCall, type MockTxClientOptions } from "./tx/mock";
export type { SimulateCapable } from "./tx/client";

// Preflight ("doctor"), rollup health, and live monitoring.
export * from "./preflight";
export * from "./health";
export * from "./monitor";

// Rollup manifest (portable config snapshot) and faucet helper.
export * from "./manifest";
export * from "./faucet";

// Bridge: binary-Merkle utilities and withdrawal-proof assembly.
export * from "./bridge/merkle";
export * from "./bridge/withdrawal";

// QCAI Rollup Copilot: read-only advisory aggregation over the QCAI/RL surfaces.
export * from "./copilot";

// Quantum-Safe Settlement Receipts: build + offline ML-DSA-87 verification.
export * from "./receipts";

// Multi-VM tooling: EVM→CosmWasm cross-VM precompile calldata.
export * from "./crossvm";

// Watchtower: auto-challenger framework for optimistic rollups.
export * from "./watchtower";
