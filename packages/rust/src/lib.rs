//! Rust Rollup Development Kit for the QoreChain network.
//!
//! This crate mirrors the TypeScript RDK (`@qorechain/rdk`): typed rollup
//! configuration with the compatibility matrix enforced client-side, the five
//! preset profiles, denom and economics helpers, binary Merkle withdrawal
//! proofs, a portable rollup manifest, read clients over REST and the `qor_`
//! JSON-RPC namespace, preflight/health/event helpers, account derivation, and
//! a signing transaction client that builds and broadcasts `rdk` messages,
//! signed hybrid (post-quantum) when given an ML-DSA-87 keypair.
//!
//! The enum and constant values mirror the on-chain `rdk` module exactly. The
//! string values are the wire values the chain expects -- do not localize or
//! re-case them. The documented parameter defaults are NOT a substitute for
//! live chain state: always read the authoritative values with the `rdk params`
//! query surface before acting on them.
//!
//! ```
//! use qorechain_rdk::presets::preset;
//! use qorechain_rdk::config::Profile;
//!
//! let config = preset(Profile::Defi)
//!     .set_rollup_id("my-defi-rollup")
//!     .build()
//!     .expect("valid config");
//! assert_eq!(config.profile, Profile::Defi);
//! ```

pub mod accounts;
pub mod bridge;
pub mod challenge_window;
pub mod client;
pub mod config;
pub mod constants;
pub mod copilot;
pub mod da;
pub mod errors;
pub mod events;
pub mod faucet;
pub mod health;
pub mod inbox;
pub mod manifest;
pub mod monitor;
pub mod pqckeys;
pub mod preflight;
pub mod presets;
pub mod privpost;
pub mod qledger;
pub mod receipts;
pub mod rewards;
pub mod rules;
pub mod transition;
pub mod tx;
pub mod utils;
pub mod zk;

pub use accounts::{
    pqc_keypair_from_env, resolve_pqc_keypair, signer_from_env, NativeAccount, PqcDerivation,
    ResolvedPqcKeypair, Signer,
};
pub use client::{AnchorView, PqcAccountView, RdkClient, RdkClientOptions};
pub use config::{
    is_vm_type, rollup_mode_errors, vm_type_label, vm_type_wire_value, BatchStatus, DaBackend,
    ExecutionVm, GasModel, Profile, ProofSystem, RollupConfig, RollupConfigBuilder,
    RollupConfigError, RollupModeInput, RollupPrivacy, RollupStatus, Sequencer, SequencerParams,
    SequencingMode, Settlement, ValidationResult, VmType,
};
pub use constants::*;
pub use copilot::{get_rollup_advice, CopilotSuggestion, RollupAdvice, SuggestionLevel};
pub use da::{
    assert_da_backend_available, build_da_blob, is_da_backend_available, DaBlob, DaError,
    DA_CELESTIA_UNAVAILABLE_MESSAGE,
};
pub use errors::{
    decode_rdk_tx_error, decode_simulate_error, pqc_error_info, rdk_error_info, DecodedRdkTxError,
    DecodedSimulateError, RdkErrorInfo,
};
pub use events::{parse_rollup_creation_burns, RollupCreationBurn};
pub use inbox::{inbox_accumulate, inbox_range_hash, posted_data_hash, EMPTY_INBOX_ACC};
pub use monitor::{events_from_tx_hash, watch_rollup, Watcher};
pub use pqckeys::{is_weak_ml_dsa_public_key, is_weak_ml_kem_public_key};
pub use presets::{preset, preset_defaults};
pub use receipts::{
    anchor_sign_bytes, build_settlement_receipt, no_anchor_message, receipt_schema_error,
    verify_settlement_receipt, ReceiptChecks, ReceiptError, ReceiptVerification,
    ReceiptVerificationMode, SettlementReceipt, RECEIPT_ALGORITHM, RECEIPT_VERSION,
    SUPPORTED_RECEIPT_VERSIONS,
};
pub use rewards::{
    batch_content_hash, batch_reward_bps, batch_reward_commitment, batch_reward_share,
    expected_batch_reward, posted_data_fee,
};
pub use tx::{
    BroadcastUncertainError, HybridSigningOptions, MockTxClient, RdkTxClient, ResendCheck,
    ResendStatus, SignBytesMode, TxOptions,
};
pub use utils::qorehash::qorehash;
pub use zk::{
    is_canonical_scalar, is_data_hash_chain_bound, to_canonical_scalar, withdrawals_root_matches,
    zk_public_input_errors, zk_public_inputs, BLS12_381_SCALAR_MODULUS,
};
