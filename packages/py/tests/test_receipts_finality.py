"""A receipt is valid only for a finalized batch, bound to the batch's own anchor."""

from __future__ import annotations

import json

import pytest

from qorrdk import anchor_sign_bytes, build_settlement_receipt, create_rdk_client, verify_settlement_receipt
from qorrdk.client.http import HttpResponse
from qorrdk.utils.bytes import bytes_to_base64

STATE_ROOT = "98d658fb28540a2eca2a8a5930c309a9c37f89979d48d025a72c36a77a74510d"
VSH = "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899"
CREATOR = "qor1creator"
LAYER = "layer-r1"


def _chain(status: str, anchor_height: int):
    """Every batch has ``status`` and the same root; one creator-signed anchor sits at ``anchor_height``."""
    from qorpqc import mldsa

    pk, sk = mldsa.keygen()
    sig = mldsa.sign(sk, anchor_sign_bytes(LAYER, anchor_height, STATE_ROOT, VSH))
    root = bytes_to_base64(bytes.fromhex(STATE_ROOT))

    def transport(method, url, headers=None, body=None):
        path = url.split("?")[0]
        if "/qorechain/rdk/v1/rollup/" in path:
            out = {"rollup": {"rollup_id": "r1", "creator": CREATOR, "status": "active", "layer_id": LAYER}}
        elif "/qorechain/rdk/v1/batch/" in path:
            idx = int(path.rsplit("/", 1)[1])
            out = {"batch": {"rollup_id": "r1", "batch_index": idx, "state_root": root, "status": status}}
        elif "/qorechain/multilayer/v1/anchors/" in path:
            out = {
                "anchors": [
                    {
                        "layer_id": LAYER,
                        "layer_height": anchor_height,
                        "state_root": root,
                        "validator_set_hash": bytes_to_base64(bytes.fromhex(VSH)),
                        "main_chain_height": 1000,
                        "anchored_at": 1700000000,
                        "pqc_aggregate_signature": bytes_to_base64(sig),
                        "transaction_count": 7,
                        "compressed_state_proof": "",
                    }
                ]
            }
        elif "/qorechain/multilayer/v1/anchor/" in path:
            out = {"anchor": {"layer_id": LAYER, "layer_height": anchor_height, "state_root": root}}
        elif "/qorechain/pqc/v1/account/" in path:
            out = {"account": {"address": CREATOR, "public_key": bytes_to_base64(pk), "algorithm_name": "ML-DSA-87"}}
        else:
            return HttpResponse(404, "Not Found", "{}")
        return HttpResponse(200, "OK", json.dumps(out))

    return create_rdk_client(transport=transport)


@pytest.mark.parametrize("status", ["submitted", "challenged"])
def test_receipt_for_a_batch_in_its_challenge_window_is_pending(status):
    c = _chain(status, 3)
    v = verify_settlement_receipt(build_settlement_receipt(c, "r1", 3), client=c)
    assert v.valid is False
    assert v.pending is True
    assert v.batch_status == status
    assert v.checks.pqc_signature is True
    assert v.checks.batch_finalized is False
    assert v.verified_receipt is None


def test_receipt_for_a_finalized_batch_is_valid():
    c = _chain("finalized", 3)
    v = verify_settlement_receipt(build_settlement_receipt(c, "r1", 3), client=c)
    assert v.valid is True
    assert v.pending is False
    assert v.checks.batch_finalized is True


def test_receipt_for_a_rejected_batch_is_never_valid_and_none_is_built():
    good = _chain("finalized", 3)
    receipt = build_settlement_receipt(good, "r1", 3)
    c = _chain("rejected", 3)
    # Each fixture has its own key: carry the rejected chain's signature over.
    receipt.pqc_signature = c.rest.get_anchors(LAYER)[0].pqc_signature
    v = verify_settlement_receipt(receipt, client=c)
    assert v.valid is False
    assert v.pending is False
    assert "rejected" in (v.reason or "")
    with pytest.raises(ValueError, match="rejected"):
        build_settlement_receipt(c, "r1", 3)


def test_another_batchs_anchor_with_the_same_root_does_not_cover_this_batch():
    # Batches 3 and 9 share a state root; only batch 9 is anchored.
    c = _chain("finalized", 9)
    with pytest.raises(ValueError):
        build_settlement_receipt(c, "r1", 3)
    borrowed = build_settlement_receipt(c, "r1", 9)
    borrowed.batch_index = 3
    v = verify_settlement_receipt(borrowed, client=c)
    assert v.valid is False
    assert v.checks.anchor_on_chain is False
