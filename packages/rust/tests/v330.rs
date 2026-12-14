//! Chain v3.3.0 client support, checked against the shared vectors in
//! `v330client.json` (the same file every language's kit tests).

use std::sync::{Arc, Mutex};

use prost::Message;
use serde_json::{json, Value};

use qorechain_rdk::accounts::{derive_pqc_canonical, NativeAccount};
use qorechain_rdk::client::http::{HttpError, HttpRequest, HttpResponse, Transport};
use qorechain_rdk::client::rest::RestClient;
use qorechain_rdk::client::views::{map_batch_view, map_params_view, map_rollup_view};
use qorechain_rdk::errors::decode_simulate_error;
use qorechain_rdk::events::{parse_rollup_creation_burns, RawEvent};
use qorechain_rdk::pqckeys::{
    is_weak_ml_dsa_public_key, is_weak_ml_dsa_public_key_v1, is_weak_ml_kem_public_key,
    is_weak_ml_kem_public_key_v1, trivial_forgery_ml_dsa_87, trivial_forgery_verifies_ml_dsa_87,
    KEY_STRUCTURE_PROBE_MESSAGE,
};
use qorechain_rdk::rewards::{
    batch_content_hash, batch_reward_bps, batch_reward_commitment, batch_reward_share,
    expected_batch_reward,
};
use qorechain_rdk::tx::codecs::{
    MsgClaimBatchReward, MsgClaimBatchRewardResponse, MsgCommitBatchReward, MsgSubmitBatch,
};
use qorechain_rdk::tx::messages::{
    claim_batch_reward_msg, commit_batch_reward_msg, SubmitBatchInput,
};
use qorechain_rdk::tx::{
    check_before_resend, minimum_fee_amount, HybridSigningOptions, RdkTxClient, ResendStatus,
    SignBytesMode, TxError, TxOptions,
};

fn vectors() -> Value {
    serde_json::from_str(include_str!("v330client.json")).unwrap()
}

fn hx(v: &Value) -> Vec<u8> {
    hex::decode(v.as_str().unwrap()).unwrap()
}

fn u(v: &Value) -> u64 {
    match v {
        Value::String(s) => s.parse().unwrap(),
        Value::Number(n) => n.as_u64().unwrap(),
        _ => panic!("not a number: {v}"),
    }
}

fn batch_of(b: &Value, sequencer: &str) -> MsgSubmitBatch {
    let opt = |k: &str| b.get(k).map(hx).unwrap_or_default();
    MsgSubmitBatch {
        sequencer: sequencer.to_string(),
        rollup_id: b["rollupId"].as_str().unwrap().to_string(),
        batch_index: u(&b["batchIndex"]),
        state_root: opt("stateRoot"),
        prev_state_root: opt("prevStateRoot"),
        tx_count: u(&b["txCount"]),
        data_hash: opt("dataHash"),
        proof: opt("proof"),
        withdrawals_root: opt("withdrawalsRoot"),
        anchor_signature: opt("anchorSignature"),
        validator_set_hash: opt("validatorSetHash"),
        inbox_end: u(&b["inboxEnd"]),
        reward_to: String::new(),
    }
}

#[test]
fn reward_commitments_match_the_chain() {
    let v = vectors();
    for c in v["rewardCommitments"].as_array().unwrap() {
        let b = batch_of(&c["batch"], "anyone");
        let name = c["name"].as_str().unwrap();
        assert_eq!(
            hex::encode(batch_content_hash(&b).unwrap()),
            c["contentHash"].as_str().unwrap(),
            "{name}"
        );
        let committer = c["committer"].as_str().unwrap();
        let chain_id = c["chainId"].as_str().unwrap();
        assert_eq!(
            hex::encode(batch_reward_commitment(chain_id, &b, committer).unwrap()),
            c["commitment"].as_str().unwrap(),
            "{name}"
        );
    }
}

#[test]
fn reward_messages_encode_like_ts() {
    let v = vectors();
    let m = &v["messages"];
    let c = &m["MsgCommitBatchReward"];
    let commit = MsgCommitBatchReward {
        committer: c["committer"].as_str().unwrap().into(),
        rollup_id: c["rollupId"].as_str().unwrap().into(),
        batch_index: u(&c["batchIndex"]),
        commitment: hx(&c["commitment"]),
    };
    assert_eq!(
        hex::encode(commit.encode_to_vec()),
        c["bytes"].as_str().unwrap()
    );

    // The builder computes the same commitment from the batch.
    let core = &v["rewardCommitments"][0];
    let b = batch_of(&core["batch"], "");
    let input = SubmitBatchInput {
        rollup_id: b.rollup_id.clone(),
        batch_index: b.batch_index,
        state_root: b.state_root.clone(),
        prev_state_root: b.prev_state_root.clone(),
        tx_count: b.tx_count,
        data_hash: b.data_hash.clone(),
        proof: b.proof.clone(),
        inbox_end: b.inbox_end,
        ..Default::default()
    };
    let built = commit_batch_reward_msg(
        core["committer"].as_str().unwrap(),
        core["chainId"].as_str().unwrap(),
        &input,
    )
    .unwrap();
    assert_eq!(built, commit);

    let c = &m["MsgClaimBatchReward"];
    let claim = claim_batch_reward_msg(
        c["claimer"].as_str().unwrap(),
        c["rollupId"].as_str().unwrap(),
        u(&c["batchIndex"]),
    );
    assert_eq!(
        hex::encode(claim.encode_to_vec()),
        c["bytes"].as_str().unwrap()
    );
    assert_eq!(
        MsgClaimBatchReward::decode(hx(&c["bytes"]).as_slice()).unwrap(),
        claim
    );
    let resp = MsgClaimBatchRewardResponse { paid: 3794 };
    assert_eq!(
        MsgClaimBatchRewardResponse::decode(resp.encode_to_vec().as_slice())
            .unwrap()
            .paid,
        3794
    );

    for key in ["MsgSubmitBatchRewardTo", "MsgSubmitBatchNoRewardTo"] {
        let c = &m[key];
        let i = &c["input"];
        let input = SubmitBatchInput {
            sequencer: i["creator"].as_str().unwrap().into(),
            rollup_id: i["rollupId"].as_str().unwrap().into(),
            batch_index: u(&i["batchIndex"]),
            state_root: hx(&i["stateRoot"]),
            prev_state_root: hx(&i["prevStateRoot"]),
            tx_count: u(&i["txCount"]),
            data_hash: hx(&i["dataHash"]),
            proof: hx(&i["proof"]),
            inbox_end: u(&i["inboxEnd"]),
            reward_to: c
                .get("rewardTo")
                .and_then(Value::as_str)
                .unwrap_or("")
                .into(),
            ..Default::default()
        };
        assert_eq!(
            hex::encode(input.to_msg().encode_to_vec()),
            c["bytes"].as_str().unwrap(),
            "{key}"
        );
    }
}

#[test]
fn shares_and_expected_reward() {
    let v = vectors();
    for s in v["shares"].as_array().unwrap() {
        let fee: u128 = s["fee"].as_str().unwrap().parse().unwrap();
        let bps = s["bps"].as_i64().unwrap();
        assert_eq!(
            batch_reward_share(fee, bps).to_string(),
            s["share"].as_str().unwrap()
        );
    }
    let e = &v["expectedReward"];
    let posts: Vec<u64> = e["posts"].as_array().unwrap().iter().map(u).collect();
    assert_eq!(
        expected_batch_reward(&posts, e["bps"].as_i64().unwrap(), u(&e["feePerByte"])).to_string(),
        e["reward"].as_str().unwrap()
    );
    assert_eq!(batch_reward_bps(None, None, false, "zk", "based"), 1000);
    assert_eq!(
        batch_reward_bps(Some(2000), Some(300), false, "optimistic", "based"),
        300
    );
    assert_eq!(batch_reward_bps(None, None, true, "zk", "based"), 0);
    assert_eq!(batch_reward_bps(None, None, false, "zk", ""), 0);
}

#[test]
fn key_structure_fees_errors_burns() {
    let v = vectors();
    for k in v["keyStructure"].as_array().unwrap() {
        let pk = hx(&k["publicKey"]);
        let weak = match k["algo"].as_str().unwrap() {
            "mldsa87" => is_weak_ml_dsa_public_key_v1(&pk),
            "mlkem1024" => is_weak_ml_kem_public_key_v1(&pk),
            other => panic!("algo {other}"),
        };
        assert_eq!(weak, k["weak"].as_bool().unwrap(), "{}", k["name"]);
    }
    for f in v["fees"].as_array().unwrap() {
        assert_eq!(
            minimum_fee_amount(u(&f["gas"])).to_string(),
            f["fee"].as_str().unwrap()
        );
    }
    assert_eq!(TxOptions::default().effective_fee_amount(), 20_000);
    let explicit = TxOptions {
        fee_amount_uqor: 77_000,
        ..Default::default()
    };
    assert_eq!(explicit.effective_fee_amount(), 77_000);

    for c in v["simulateErrors"].as_array().unwrap() {
        let d = decode_simulate_error(c["text"].as_str().unwrap());
        let text = c["text"].as_str().unwrap();
        assert_eq!(d.codespace, c["codespace"].as_str().unwrap_or(""), "{text}");
        assert_eq!(u64::from(d.code), c["code"].as_u64().unwrap_or(0), "{text}");
        assert_eq!(d.kind, c["kind"].as_str().unwrap(), "{text}");
        if let Some(detail) = c.get("detail").and_then(Value::as_str) {
            assert_eq!(d.detail, detail, "{text}");
        }
    }

    for case in v["burnEvents"].as_array().unwrap() {
        let events: Vec<RawEvent> = case["events"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| RawEvent {
                event_type: e["type"].as_str().unwrap().into(),
                attributes: e["attributes"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|a| {
                        (
                            a["key"].as_str().unwrap().into(),
                            a["value"].as_str().unwrap().into(),
                        )
                    })
                    .collect(),
            })
            .collect();
        let got = parse_rollup_creation_burns(&events);
        let want = case["burns"].as_array().unwrap();
        assert_eq!(got.len(), want.len(), "{}", case["name"]);
        for (g, w) in got.iter().zip(want) {
            assert_eq!(g.amount_uqor, w["amountUqor"].as_str().unwrap());
            assert_eq!(g.rollup_id, w["rollupId"].as_str().unwrap());
            assert_eq!(g.msg_index, w["msgIndex"].as_str().unwrap());
            assert_eq!(g.named, w["named"].as_bool().unwrap());
        }
    }
}

#[test]
fn views_read_reward_fields() {
    let p = map_params_view(
        &json!({ "prover_reward_bps": 1500, "batch_rewards_off": false, "batch_reward_commit_ttl_blocks": "100" }),
    );
    assert_eq!(p.prover_reward_bps, Some(1500));
    assert_eq!(p.proposer_reward_bps, None);
    assert_eq!(p.batch_rewards_off, Some(false));
    assert_eq!(p.batch_reward_commit_ttl_blocks, Some(100));
    let r = map_rollup_view(&json!({ "batch_reward_pool": "4242" }));
    assert_eq!(r.batch_reward_pool, "4242");
    let b = map_batch_view(&json!({ "reward_claim": "3794", "reward_paid": "0", "reward_to": "" }));
    assert_eq!(
        (
            b.reward_claim.as_str(),
            b.reward_paid.as_str(),
            b.reward_to.as_str()
        ),
        ("3794", "0", "")
    );
}

#[test]
fn resend_decisions() {
    assert_eq!(
        check_before_resend("ab", true, None, Some(3)).status,
        ResendStatus::Included
    );
    assert_eq!(
        check_before_resend("ab", false, Some(4), Some(3)).status,
        ResendStatus::SequenceUsed
    );
    assert_eq!(
        check_before_resend("ab", false, Some(3), Some(3)).status,
        ResendStatus::SafeToResend
    );
    assert_eq!(
        check_before_resend("ab", false, Some(3), None).status,
        ResendStatus::Unknown
    );
    assert_eq!(check_before_resend("ab", false, None, None).tx_hash, "AB");
}

// ---- client paths against a scripted node ----

const MNEMONIC: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

type Answer = Result<(u16, Value), String>;

/// A node: answers by URL from a script; records the requests.
struct Node {
    routes: Mutex<Vec<(String, Answer)>>,
    urls: Mutex<Vec<String>>,
}

impl Node {
    fn new(routes: Vec<(&str, Answer)>) -> Arc<Self> {
        Arc::new(Node {
            routes: Mutex::new(
                routes
                    .into_iter()
                    .map(|(k, v)| (k.to_string(), v))
                    .collect(),
            ),
            urls: Mutex::new(Vec::new()),
        })
    }
}

impl Transport for Node {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
        self.urls.lock().unwrap().push(request.url.clone());
        for (needle, answer) in self.routes.lock().unwrap().iter() {
            if request.url.contains(needle.as_str()) {
                return match answer {
                    Ok((status, body)) => Ok(HttpResponse {
                        status: *status,
                        body: body.to_string(),
                    }),
                    Err(e) => Err(HttpError(e.clone())),
                };
            }
        }
        Ok(HttpResponse {
            status: 404,
            body: "{}".into(),
        })
    }
}

fn hybrid_client(node: Arc<Node>) -> RdkTxClient<NativeAccount> {
    let account = NativeAccount::from_mnemonic_default(MNEMONIC).unwrap();
    let address = account.address().to_string();
    let rest = RestClient::with_transport("http://node.example", node);
    RdkTxClient::new_with_options(
        account,
        rest,
        "qorechain-diana",
        1,
        0,
        HybridSigningOptions {
            pqc_keypair: Some(derive_pqc_canonical(&address, MNEMONIC)),
            sign_bytes_version: SignBytesMode::V2,
            include_pqc_public_key: true,
        },
    )
    .unwrap()
}

#[test]
fn registration_already_registered_with_another_key_names_rotation() {
    let node = Node::new(vec![
        (
            "/cosmos/tx/v1beta1/txs",
            Ok((
                200,
                json!({ "tx_response": { "code": 7, "codespace": "pqc", "raw_log": "already registered" } }),
            )),
        ),
        (
            "/qorechain/pqc/v1/account/",
            Ok((200, json!({ "account": { "public_key": "AAEC" } }))),
        ),
    ]);
    let c = hybrid_client(node);
    let err = c.claim_batch_reward("r", 1, &TxOptions::default());
    let text = err.unwrap_err().to_string();
    assert!(text.contains("MsgRotatePQCKey"), "{text}");
}

#[test]
fn registration_pop_refusal_is_explained() {
    let node = Node::new(vec![(
        "/cosmos/tx/v1beta1/txs",
        Ok((
            200,
            json!({ "tx_response": { "code": 231, "codespace": "pqc", "raw_log": "proof of possession does not verify" } }),
        )),
    )]);
    let c = hybrid_client(node);
    let text = c
        .claim_batch_reward("r", 1, &TxOptions::default())
        .unwrap_err()
        .to_string();
    assert!(
        text.contains("A missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee.")
            && text.contains("do not retry in a loop"),
        "{text}"
    );
}

#[test]
fn broadcast_timeout_is_uncertain_and_carries_hash_and_sequence() {
    let node = Node::new(vec![("/cosmos/tx/v1beta1/txs", Err("timed out".into()))]);
    let account = NativeAccount::from_mnemonic_default(MNEMONIC).unwrap();
    let rest = RestClient::with_transport("http://node.example", node);
    let c = RdkTxClient::new(account, rest, "qorechain-diana", 1, 5);
    match c.claim_batch_reward("r", 1, &TxOptions::default()) {
        Err(TxError::Uncertain(u)) => {
            assert_eq!(u.signed_sequence, Some(5));
            assert_eq!(u.tx_hash.len(), 64);
            assert_eq!(u.tx_hash, u.tx_hash.to_uppercase());
        }
        other => panic!("want Uncertain, got {other:?}"),
    }
}

#[test]
fn check_before_resend_reads_tx_then_sequence() {
    let node = Node::new(vec![
        ("/cosmos/tx/v1beta1/txs/", Ok((404, json!({})))),
        (
            "/cosmos/auth/v1beta1/accounts/",
            Ok((200, json!({ "account": { "sequence": "6" } }))),
        ),
    ]);
    let account = NativeAccount::from_mnemonic_default(MNEMONIC).unwrap();
    let rest = RestClient::with_transport("http://node.example", node);
    let c = RdkTxClient::new(account, rest, "qorechain-diana", 1, 5);
    let r = c.check_before_resend("BEEF", Some(5)).unwrap();
    assert_eq!(r.status, ResendStatus::SequenceUsed);
    assert_eq!(r.current_sequence, Some(6));
}

#[test]
fn key_structure_rule_v2_chain_vectors() {
    use sha2::{Digest, Sha256};
    let raw = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/key-structure-v2.json"
    ))
    .unwrap();
    let v: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(
        KEY_STRUCTURE_PROBE_MESSAGE,
        v["probeMessage"].as_str().unwrap().as_bytes()
    );
    let truth = |x: &Value| x == &Value::Bool(true) || x == "True";
    for c in v["vectors"].as_array().unwrap() {
        let name = c["Name"].as_str().unwrap();
        let pk = hex::decode(c["PublicKey"].as_str().unwrap()).unwrap();
        let kem = c["Algorithm"] == "ML-KEM-1024";
        let (v1, v2) = if kem {
            (
                is_weak_ml_kem_public_key_v1(&pk),
                is_weak_ml_kem_public_key(&pk),
            )
        } else {
            (
                is_weak_ml_dsa_public_key_v1(&pk),
                is_weak_ml_dsa_public_key(&pk),
            )
        };
        assert_eq!(
            (v1, v2),
            (truth(&c["WeakV1"]), truth(&c["WeakV2"])),
            "{name}"
        );
        if let Some(want) = c.get("ProbeForgerySha256").and_then(|x| x.as_str()) {
            let forgery = trivial_forgery_ml_dsa_87(&pk, KEY_STRUCTURE_PROBE_MESSAGE);
            assert_eq!(hex::encode(Sha256::digest(&forgery)), want, "{name}");
            assert_eq!(
                trivial_forgery_verifies_ml_dsa_87(&pk),
                truth(&c["ProbeForgeryVerifies"]),
                "{name}"
            );
        }
    }
}
