"""Chain v3.3.0 client support, against the vectors shared with every language."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

import pytest
from qorsdk.signbytes import clear_sign_bytes_cache

from qorrdk import (
    BroadcastUncertainError,
    RdkTxClient,
    SubmitBatchInput,
    TxOptions,
    batch_content_hash,
    batch_reward_commitment,
    batch_reward_share,
    check_before_resend,
    claim_batch_reward_msg,
    commit_batch_reward_msg,
    decode_simulate_error,
    derive_native_account,
    expected_batch_reward,
    is_weak_ml_dsa_public_key,
    is_weak_ml_kem_public_key,
    minimum_fee_amount,
    parse_rollup_creation_burns,
    signer_from_private_key,
    submit_batch_msg,
)
from qorrdk.client.http import HttpResponse
from qorrdk.rewards import BatchContent
from qorrdk import derive_pqc_canonical

V330 = json.loads((Path(__file__).parent / "v330client.json").read_text())
REST = "http://rest.test"


def _batch(b: dict) -> BatchContent:
    return BatchContent(
        rollup_id=b["rollupId"],
        batch_index=int(b["batchIndex"]),
        state_root=b["stateRoot"],
        prev_state_root=b["prevStateRoot"],
        tx_count=int(b["txCount"]),
        data_hash=b["dataHash"],
        proof=b["proof"],
        withdrawals_root=b["withdrawalsRoot"],
        anchor_signature=b["anchorSignature"],
        validator_set_hash=b["validatorSetHash"],
        inbox_end=int(b["inboxEnd"]),
    )


def test_reward_commitments():
    for c in V330["rewardCommitments"]:
        b = _batch(c["batch"])
        assert batch_content_hash(b).hex() == c["contentHash"], c["name"]
        assert batch_reward_commitment(c["chainId"], b, c["committer"]).hex() == c["commitment"], c["name"]


def test_reward_commitment_range_checks():
    with pytest.raises(ValueError):
        batch_content_hash(BatchContent(rollup_id="r", batch_index=1 << 64))
    with pytest.raises(ValueError):
        batch_reward_commitment("c" * 70000, BatchContent(rollup_id="r", batch_index=0), "q")


def test_reward_message_bytes():
    m = V330["messages"]
    core = V330["rewardCommitments"][0]
    b = core["batch"]
    batch = SubmitBatchInput(
        sequencer="qor1s",
        rollup_id=b["rollupId"],
        batch_index=b["batchIndex"],
        state_root=b["stateRoot"],
        prev_state_root=b["prevStateRoot"],
        tx_count=b["txCount"],
        data_hash=b["dataHash"],
        proof=b["proof"],
        inbox_end=b["inboxEnd"],
    )
    commit = commit_batch_reward_msg(committer=core["committer"], chain_id=core["chainId"], batch=batch)
    assert commit.type_url == "/qorechain.rdk.v1.MsgCommitBatchReward"
    assert commit.value.hex() == m["MsgCommitBatchReward"]["bytes"]
    c = m["MsgClaimBatchReward"]
    claim = claim_batch_reward_msg(claimer=c["claimer"], rollup_id=c["rollupId"], batch_index=c["batchIndex"])
    assert claim.type_url == "/qorechain.rdk.v1.MsgClaimBatchReward"
    assert claim.value.hex() == c["bytes"]
    for v in (m["MsgSubmitBatchRewardTo"], m["MsgSubmitBatchNoRewardTo"]):
        i = v["input"]
        enc = submit_batch_msg(
            SubmitBatchInput(
                sequencer=i["creator"],
                rollup_id=i["rollupId"],
                batch_index=i["batchIndex"],
                state_root=i["stateRoot"],
                prev_state_root=i["prevStateRoot"],
                tx_count=i["txCount"],
                data_hash=i["dataHash"],
                proof=i["proof"],
                inbox_end=i["inboxEnd"],
                reward_to=i["rewardTo"],
            )
        )
        assert enc.value.hex() == v["bytes"]


def test_shares_and_expected_reward():
    for s in V330["shares"]:
        assert str(batch_reward_share(int(s["fee"]), s["bps"])) == s["share"]
    e = V330["expectedReward"]
    assert str(expected_batch_reward(e["posts"], e["bps"], fee_per_byte=e["feePerByte"])) == e["reward"]


from qorrdk.pqckeys import is_weak_ml_dsa_public_key_v1, is_weak_ml_kem_public_key_v1  # noqa: E402


def test_key_structure_rule():
    for k in V330["keyStructure"]:
        pk = bytes.fromhex(k["publicKey"])
        weak = is_weak_ml_kem_public_key_v1(pk) if k["algo"] == "mlkem1024" else is_weak_ml_dsa_public_key_v1(pk)
        assert weak is k["weak"], k["name"]


def test_key_structure_rule_v2_chain_vectors():
    import hashlib
    import json
    from pathlib import Path

    from qorrdk.pqckeys import (
        KEY_STRUCTURE_PROBE_MESSAGE,
        trivial_forgery_ml_dsa_87,
        trivial_forgery_verifies_ml_dsa_87,
    )

    data = json.loads((Path(__file__).parent / "key-structure-v2.json").read_text())
    assert KEY_STRUCTURE_PROBE_MESSAGE.decode() == data["probeMessage"]

    def truth(v):
        return v is True or v == "True"

    for v in data["vectors"]:
        pk = bytes.fromhex(v["PublicKey"])
        kem = v["Algorithm"] == "ML-KEM-1024"
        v1 = is_weak_ml_kem_public_key_v1(pk) if kem else is_weak_ml_dsa_public_key_v1(pk)
        v2 = is_weak_ml_kem_public_key(pk) if kem else is_weak_ml_dsa_public_key(pk)
        assert (v1, v2) == (truth(v["WeakV1"]), truth(v["WeakV2"])), v["Name"]
        if "ProbeForgerySha256" in v:
            forgery = trivial_forgery_ml_dsa_87(pk, KEY_STRUCTURE_PROBE_MESSAGE)
            assert hashlib.sha256(forgery).hexdigest() == v["ProbeForgerySha256"], v["Name"]
            assert trivial_forgery_verifies_ml_dsa_87(pk) is truth(v["ProbeForgeryVerifies"]), v["Name"]


def test_default_fees():
    for f in V330["fees"]:
        assert str(minimum_fee_amount(f["gas"])) == f["fee"]
    assert TxOptions().effective_fee_amount() == "20000"
    assert TxOptions(gas_limit=600000).effective_fee_amount() == "60000"
    assert TxOptions(fee_amount="123").effective_fee_amount() == "123"


def test_simulate_refusals():
    for c in V330["simulateErrors"]:
        d = decode_simulate_error(c["text"])
        assert (d.codespace, d.code, d.kind, d.detail) == (c["codespace"], c["code"], c["kind"], c["detail"]), c["text"]


def test_creation_burns_both_forms():
    for c in V330["burnEvents"]:
        got = [
            {"amountUqor": b.amount_uqor, "rollupId": b.rollup_id, "msgIndex": b.msg_index, "named": b.named}
            for b in parse_rollup_creation_burns(c["events"])
        ]
        assert got == c["burns"], c["name"]


def test_resend_check_cases():
    def run(found, seq, **kw):
        return check_before_resend(
            find_tx=lambda h: {"code": 0, "height": 9} if found else None,
            current_sequence=lambda a: seq,
            address="a",
            **kw,
        ).status

    assert run(True, 6, tx_hash="AB", signed_sequence=5) == "included"
    assert run(False, 6, tx_hash="AB", signed_sequence=5) == "sequence_used"
    assert run(False, 5, tx_hash="AB", signed_sequence=5) == "safe_to_resend"
    assert run(False, 5, tx_hash="AB") == "unknown"


# --- client paths -------------------------------------------------------- #


class Transport:
    def __init__(self, posts=(), routes=None, post_error=None):
        self.posts = list(posts)
        self.routes = routes or {}
        self.post_error = post_error
        self.calls = []

    def __call__(self, method, url, headers=None, body=None):
        self.calls.append((method, url, body))
        if method == "POST" and url.endswith("/cosmos/tx/v1beta1/txs"):
            if self.post_error is not None:
                raise self.post_error
            return HttpResponse(200, "OK", json.dumps(self.posts.pop(0)))
        for needle, payload in self.routes.items():
            if needle in url:
                if isinstance(payload, HttpResponse):
                    return payload
                return HttpResponse(200, "OK", json.dumps(payload))
        return HttpResponse(404, "Not Found", "{}")


MNEMONIC = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"


@pytest.fixture(autouse=True)
def _fresh_cache():
    clear_sign_bytes_cache()
    yield
    clear_sign_bytes_cache()


def _client(transport, include=True):
    acct = derive_native_account(MNEMONIC)
    return RdkTxClient(
        rest_url=REST,
        chain_id="qorechain-diana",
        signer=signer_from_private_key(acct.private_key),
        transport=transport,
        pqc_keypair=derive_pqc_canonical(acct.address, MNEMONIC),
        include_pqc_public_key=include,
        sign_bytes_version="v2",
    ), acct


ACCOUNT = {"/cosmos/auth/v1beta1/accounts/": {"account": {"account_number": "4", "sequence": "9"}}}


def test_already_registered_with_another_key_stops():
    other = derive_pqc_canonical(derive_native_account(MNEMONIC).address, "legal winner thank year wave sausage worth useful legal winner thank yellow")
    routes = dict(ACCOUNT)
    routes["/qorechain/pqc/v1/account/"] = {"account": {"public_key": base64.b64encode(other.public_key).decode()}}
    t = Transport(posts=[{"tx_response": {"txhash": "REG", "code": 7, "codespace": "pqc"}}], routes=routes)
    client, _ = _client(t)
    with pytest.raises(RuntimeError, match="different post-quantum key.*MsgRotatePQCKey"):
        client.pause_rollup(rollup_id="r-1", reason="")


def test_already_registered_with_this_key_goes_on():
    client, acct = _client(None)  # build first to read the key
    key = client._pqc_keypair.public_key
    routes = dict(ACCOUNT)
    routes["/qorechain/pqc/v1/account/"] = {"account": {"public_key": base64.b64encode(bytes(key)).decode()}}
    t = Transport(
        posts=[{"tx_response": {"txhash": "REG", "code": 7, "codespace": "pqc"}}, {"tx_response": {"txhash": "REAL", "code": 0}}],
        routes=routes,
    )
    client, _ = _client(t)
    assert client.pause_rollup(rollup_id="r-1", reason="").tx_hash == "REAL"


def test_refused_proof_of_possession_is_explained_and_not_retried():
    t = Transport(posts=[{"tx_response": {"txhash": "REG", "code": 231, "codespace": "pqc"}}], routes=dict(ACCOUNT))
    client, _ = _client(t)
    with pytest.raises(RuntimeError, match="is missing or does not verify.*A missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee.*do not retry in a loop"):
        client.pause_rollup(rollup_id="r-1", reason="")
    assert sum(1 for c in t.calls if c[0] == "POST") == 1


def test_broadcast_timeout_carries_hash_and_sequence_and_is_not_retried():
    t = Transport(routes=dict(ACCOUNT), post_error=TimeoutError("read timed out"))
    client, _ = _client(t, include=False)
    with pytest.raises(BroadcastUncertainError) as info:
        client.pause_rollup(rollup_id="r-1", reason="")
    err = info.value
    assert err.signed_sequence == 9
    posted = [c for c in t.calls if c[0] == "POST" and c[1].endswith("/cosmos/tx/v1beta1/txs")]
    assert len(posted) == 1
    tx_bytes = base64.b64decode(json.loads(posted[0][2])["tx_bytes"])
    assert err.tx_hash == hashlib.sha256(tx_bytes).hexdigest().upper()
    # Not on chain yet, sequence unchanged: safe to resend at the same sequence.
    assert client.check_before_resend(err).status == "safe_to_resend"
    t.routes["/cosmos/auth/v1beta1/accounts/"] = {"account": {"account_number": "4", "sequence": "10"}}
    assert client.check_before_resend(err).status == "sequence_used"
    t.routes["/cosmos/tx/v1beta1/txs/"] = {"tx_response": {"code": 0, "height": "77"}}
    assert client.check_before_resend(err).status == "included"


def test_gateway_error_is_uncertain():
    class T(Transport):
        def __call__(self, method, url, headers=None, body=None):
            if method == "POST":
                self.calls.append((method, url, body))
                return HttpResponse(504, "Gateway Timeout", "")
            return super().__call__(method, url, headers, body)

    client, _ = _client(T(routes=dict(ACCOUNT)), include=False)
    with pytest.raises(BroadcastUncertainError):
        client.pause_rollup(rollup_id="r-1", reason="")


# --- automatic gas when a call names no options ---


def _posted_fee(t):
    from cosmpy.protos.cosmos.tx.v1beta1.tx_pb2 import AuthInfo, TxRaw

    posted = [c for c in t.calls if c[0] == "POST" and c[1].endswith("/cosmos/tx/v1beta1/txs")]
    assert len(posted) == 1
    raw = TxRaw.FromString(base64.b64decode(json.loads(posted[0][2])["tx_bytes"]))
    fee = AuthInfo.FromString(raw.auth_info_bytes).fee
    return fee.gas_limit, fee.amount[0].amount


def test_no_options_uses_simulated_gas_times_1_4_at_the_fee_floor():
    routes = dict(ACCOUNT)
    routes["/cosmos/tx/v1beta1/simulate"] = {"gas_info": {"gas_used": "250000"}}
    t = Transport(posts=[{"tx_response": {"code": 0, "txhash": "AB"}}], routes=routes)
    client, _ = _client(t, include=False)
    client.pause_rollup(rollup_id="r-1", reason="")
    assert _posted_fee(t) == (350000, "35000")


def test_explicit_options_are_not_simulated():
    t = Transport(posts=[{"tx_response": {"code": 0, "txhash": "AB"}}], routes=dict(ACCOUNT))
    client, _ = _client(t, include=False)
    client.pause_rollup(rollup_id="r-1", reason="", opts=TxOptions(gas_limit=300000))
    assert not [c for c in t.calls if c[1].endswith("/simulate")]
    assert _posted_fee(t) == (300000, "30000")


def test_no_estimate_keeps_the_default_gas():
    t = Transport(posts=[{"tx_response": {"code": 0, "txhash": "AB"}}], routes=dict(ACCOUNT))
    client, _ = _client(t, include=False)
    client.pause_rollup(rollup_id="r-1", reason="")
    assert _posted_fee(t) == (200000, "20000")


def test_refused_simulation_sends_nothing():
    routes = dict(ACCOUNT)
    routes["/cosmos/tx/v1beta1/simulate"] = HttpResponse(
        400,
        "Bad Request",
        json.dumps({"code": 6, "message": "rpc error: code = Unknown desc = failed to execute message; message index: 0: batch index 400 outside the commitment window 1..16: invalid batch reward commitment [cosmossdk.io/errors@v1.0.2/errors.go:155] with gas used: '103352': unknown request"}),
    )
    t = Transport(routes=routes)
    client, _ = _client(t, include=False)
    from qorrdk.tx.client import SimulateRefusedError

    with pytest.raises(SimulateRefusedError):
        client.pause_rollup(rollup_id="r-1", reason="")
    assert not [c for c in t.calls if c[1].endswith("/cosmos/tx/v1beta1/txs")]
