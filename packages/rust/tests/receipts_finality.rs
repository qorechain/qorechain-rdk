//! A settlement receipt is valid only for a finalized batch, bound to the
//! batch's own anchor (the chain writes it at layer height = batch index).

use std::sync::Arc;

use qorechain_rdk::client::http::{HttpError, HttpRequest, HttpResponse, Transport};
use qorechain_rdk::client::{RdkClient, RdkClientOptions};
use qorechain_rdk::receipts::{
    anchor_sign_bytes, build_settlement_receipt, verify_settlement_receipt,
};

const STATE_ROOT: &str = "98d658fb28540a2eca2a8a5930c309a9c37f89979d48d025a72c36a77a74510d";
const VSH: &str = "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899";
const CREATOR: &str = "qor1creator";
const LAYER: &str = "layer-r1";

fn b64(bytes: &[u8]) -> String {
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine as _;
    STANDARD.encode(bytes)
}

/// Every batch has `status` and the same root; one creator-signed anchor sits
/// at `anchor_height`.
struct Chain {
    status: String,
    anchor_height: u64,
    public_key: Vec<u8>,
    signature: Vec<u8>,
}

impl Transport for Chain {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
        let path = request.url.split('?').next().unwrap_or("").to_string();
        let root = b64(&hex::decode(STATE_ROOT).unwrap());
        let body = if path.contains("/qorechain/rdk/v1/rollup/") {
            serde_json::json!({"rollup": {"rollup_id": "r1", "creator": CREATOR, "layer_id": LAYER, "status": "active"}})
        } else if path.contains("/qorechain/rdk/v1/batch/") {
            let idx: u64 = path.rsplit('/').next().unwrap().parse().unwrap();
            serde_json::json!({"batch": {"rollup_id": "r1", "batch_index": idx, "state_root": root, "status": self.status}})
        } else if path.contains("/qorechain/multilayer/v1/anchors/") {
            serde_json::json!({"anchors": [{
                "layer_id": LAYER,
                "layer_height": self.anchor_height,
                "state_root": root,
                "validator_set_hash": b64(&hex::decode(VSH).unwrap()),
                "main_chain_height": 1000,
                "anchored_at": 1_700_000_000,
                "pqc_aggregate_signature": b64(&self.signature),
                "transaction_count": 3
            }]})
        } else if path.contains("/qorechain/multilayer/v1/anchor/") {
            serde_json::json!({"anchor": {"layer_id": LAYER, "layer_height": self.anchor_height, "state_root": root}})
        } else if path.contains("/qorechain/pqc/v1/account/") {
            serde_json::json!({"account": {"address": CREATOR, "public_key": b64(&self.public_key), "algorithm_name": "ML-DSA-87"}})
        } else {
            return Ok(HttpResponse {
                status: 404,
                body: "{}".to_string(),
            });
        };
        Ok(HttpResponse {
            status: 200,
            body: body.to_string(),
        })
    }
}

fn chain(status: &str, anchor_height: u64) -> RdkClient {
    let (pk, sk) = qorechain_pqc::mldsa::ml_dsa_87::keygen().unwrap();
    let sig = qorechain_pqc::mldsa::ml_dsa_87::sign(
        &sk,
        &anchor_sign_bytes(LAYER, anchor_height, STATE_ROOT, VSH),
    )
    .unwrap();
    RdkClient::new(RdkClientOptions {
        transport: Some(Arc::new(Chain {
            status: status.to_string(),
            anchor_height,
            public_key: pk,
            signature: sig,
        })),
        ..Default::default()
    })
}

#[test]
fn a_receipt_for_a_batch_in_its_challenge_window_is_pending_not_valid() {
    for status in ["submitted", "challenged"] {
        let c = chain(status, 3);
        let receipt = build_settlement_receipt(&c, "r1", 3).expect("builds");
        let v = verify_settlement_receipt(&receipt, None, Some(&c));
        assert!(!v.valid, "{status}");
        assert!(v.pending, "{status}");
        assert_eq!(v.batch_status.as_deref(), Some(status));
        assert!(v.checks.pqc_signature);
        assert!(!v.checks.batch_finalized);
        assert!(v.verified_receipt.is_none());
    }
    let c = chain("finalized", 3);
    let v = verify_settlement_receipt(
        &build_settlement_receipt(&c, "r1", 3).unwrap(),
        None,
        Some(&c),
    );
    assert!(v.valid, "{:?}", v.reason);
    assert!(!v.pending);
    assert!(v.checks.batch_finalized);
}

#[test]
fn a_receipt_for_a_rejected_batch_is_never_valid_and_none_is_built() {
    let mut receipt = build_settlement_receipt(&chain("finalized", 3), "r1", 3).unwrap();
    let c = chain("rejected", 3);
    // Each fixture has its own key: carry the rejected chain's signature over.
    receipt.pqc_signature = c.rest.get_anchors(LAYER).unwrap()[0].pqc_signature.clone();
    let v = verify_settlement_receipt(&receipt, None, Some(&c));
    assert!(!v.valid);
    assert!(!v.pending);
    assert!(v.reason.unwrap_or_default().contains("rejected"));
    assert!(build_settlement_receipt(&c, "r1", 3).is_err());
}

#[test]
fn another_batchs_anchor_with_the_same_root_does_not_cover_this_batch() {
    // Batches 3 and 9 share a state root; only batch 9 is anchored.
    let c = chain("finalized", 9);
    assert!(build_settlement_receipt(&c, "r1", 3).is_err());
    let mut borrowed = build_settlement_receipt(&c, "r1", 9).unwrap();
    borrowed.batch_index = 3;
    let v = verify_settlement_receipt(&borrowed, None, Some(&c));
    assert!(!v.valid);
    assert!(!v.checks.anchor_on_chain);
}
