package io.github.qorechain.rdk;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.qorechain.pqc.PqcKeypair;
import io.github.qorechain.rdk.accounts.Account;
import io.github.qorechain.rdk.accounts.Accounts;
import io.github.qorechain.rdk.client.RestClient;
import io.github.qorechain.rdk.client.Transport;
import io.github.qorechain.rdk.client.Views;
import io.github.qorechain.rdk.errors.RdkErrors;
import io.github.qorechain.rdk.events.Events;
import io.github.qorechain.rdk.pqckeys.PqcKeys;
import io.github.qorechain.rdk.rewards.BatchRewards;
import io.github.qorechain.rdk.tx.Fees;
import io.github.qorechain.rdk.tx.HybridSigningOptions;
import io.github.qorechain.rdk.tx.Messages;
import io.github.qorechain.rdk.tx.Messages.MsgSubmitBatch;
import io.github.qorechain.rdk.tx.Msg;
import io.github.qorechain.rdk.tx.RdkTxClient;
import io.github.qorechain.rdk.tx.Resend;
import io.github.qorechain.rdk.tx.Tx;
import io.github.qorechain.rdk.tx.TxBackend.TxParams;
import io.github.qorechain.tx.Authenticator;
import io.github.qorechain.tx.SignBytes;
import java.io.InputStream;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Chain v3.3.0 client support, checked against the shared vectors in {@code v330client.json}. */
class V330Test {
    private static final JsonNode V = load();
    private static final HexFormat HEX = HexFormat.of();

    private static JsonNode load() {
        try (InputStream in = V330Test.class.getResourceAsStream("/v330client.json")) {
            return new ObjectMapper().readTree(in);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hx(JsonNode n) {
        return n == null || n.isNull() ? new byte[0] : HEX.parseHex(n.asText());
    }

    private static long u(JsonNode n) {
        return Long.parseUnsignedLong(n.asText());
    }

    private static MsgSubmitBatch batch(JsonNode b) {
        MsgSubmitBatch m = new MsgSubmitBatch();
        m.rollupId = b.get("rollupId").asText();
        m.batchIndex = u(b.get("batchIndex"));
        m.stateRoot = hx(b.get("stateRoot"));
        m.prevStateRoot = hx(b.get("prevStateRoot"));
        m.txCount = u(b.get("txCount"));
        m.dataHash = hx(b.get("dataHash"));
        m.proof = hx(b.get("proof"));
        m.withdrawalsRoot = hx(b.get("withdrawalsRoot"));
        m.anchorSignature = hx(b.get("anchorSignature"));
        m.validatorSetHash = hx(b.get("validatorSetHash"));
        m.inboxEnd = u(b.get("inboxEnd"));
        return m;
    }

    @Test
    void rewardCommitmentsMatchTheChain() {
        for (JsonNode c : V.get("rewardCommitments")) {
            MsgSubmitBatch b = batch(c.get("batch"));
            String name = c.get("name").asText();
            assertEquals(c.get("contentHash").asText(), HEX.formatHex(BatchRewards.contentHash(b)), name);
            assertEquals(c.get("commitment").asText(),
                    HEX.formatHex(BatchRewards.commitment(c.get("chainId").asText(), b, c.get("committer").asText())), name);
        }
    }

    @Test
    void rewardMessagesEncodeLikeTs() {
        JsonNode m = V.get("messages");
        JsonNode core = V.get("rewardCommitments").get(0);
        JsonNode b = core.get("batch");
        Messages.SubmitBatchInput in = new Messages.SubmitBatchInput();
        in.rollupId = b.get("rollupId").asText();
        in.batchIndex = u(b.get("batchIndex"));
        in.stateRoot = hx(b.get("stateRoot"));
        in.prevStateRoot = hx(b.get("prevStateRoot"));
        in.txCount = u(b.get("txCount"));
        in.dataHash = hx(b.get("dataHash"));
        in.proof = hx(b.get("proof"));
        in.inboxEnd = u(b.get("inboxEnd"));
        Messages.MsgCommitBatchReward commit =
                Messages.commitBatchRewardMsg(core.get("committer").asText(), core.get("chainId").asText(), in);
        assertEquals(m.get("MsgCommitBatchReward").get("bytes").asText(), HEX.formatHex(commit.marshal()));

        JsonNode c = m.get("MsgClaimBatchReward");
        Messages.MsgClaimBatchReward claim = Messages.claimBatchRewardMsg(
                c.get("claimer").asText(), c.get("rollupId").asText(), u(c.get("batchIndex")));
        assertEquals(c.get("bytes").asText(), HEX.formatHex(claim.marshal()));
        assertEquals(3794, Messages.MsgClaimBatchRewardResponse.decode(new byte[] {0x08, (byte) 0xd2, 0x1d}).paid);

        for (String key : List.of("MsgSubmitBatchRewardTo", "MsgSubmitBatchNoRewardTo")) {
            JsonNode s = m.get(key);
            JsonNode i = s.get("input");
            Messages.SubmitBatchInput si = new Messages.SubmitBatchInput();
            si.sequencer = i.get("creator").asText();
            si.rollupId = i.get("rollupId").asText();
            si.batchIndex = u(i.get("batchIndex"));
            si.stateRoot = hx(i.get("stateRoot"));
            si.prevStateRoot = hx(i.get("prevStateRoot"));
            si.txCount = u(i.get("txCount"));
            si.dataHash = hx(i.get("dataHash"));
            si.proof = hx(i.get("proof"));
            si.inboxEnd = u(i.get("inboxEnd"));
            si.rewardTo = s.has("rewardTo") ? s.get("rewardTo").asText() : null;
            assertEquals(s.get("bytes").asText(), HEX.formatHex(Messages.submitBatchMsg(si).marshal()), key);
        }
    }

    @Test
    void sharesAndExpectedReward() {
        for (JsonNode s : V.get("shares")) {
            assertEquals(s.get("share").asText(),
                    BatchRewards.batchRewardShare(new BigInteger(s.get("fee").asText()), s.get("bps").asLong()).toString());
        }
        JsonNode e = V.get("expectedReward");
        long[] posts = new long[e.get("posts").size()];
        for (int i = 0; i < posts.length; i++) {
            posts[i] = e.get("posts").get(i).asLong();
        }
        assertEquals(e.get("reward").asText(),
                BatchRewards.expectedBatchReward(posts, e.get("bps").asLong(), e.get("feePerByte").asLong()).toString());
        assertEquals(1000, BatchRewards.batchRewardBps(null, null, false, "zk", "based"));
        assertEquals(300, BatchRewards.batchRewardBps(2000L, 300L, false, "optimistic", "based"));
        assertEquals(0, BatchRewards.batchRewardBps(null, null, true, "zk", "based"));
    }

    @Test
    void keyStructureFeesErrorsBurns() {
        for (JsonNode k : V.get("keyStructure")) {
            byte[] pk = hx(k.get("publicKey"));
            boolean weak = "mldsa87".equals(k.get("algo").asText())
                    ? PqcKeys.isWeakMlDsaPublicKeyV1(pk)
                    : PqcKeys.isWeakMlKemPublicKeyV1(pk);
            assertEquals(k.get("weak").asBoolean(), weak, k.get("name").asText());
        }
        for (JsonNode f : V.get("fees")) {
            assertEquals(f.get("fee").asText(), Fees.minimumFeeAmount(f.get("gas").asLong()).toString());
        }
        assertEquals("20000", Fees.orMinimum(null).amount.get(0).amount);
        assertEquals("60000", Fees.orMinimum(new Tx.Fee(List.of(), 600000)).amount.get(0).amount);

        for (JsonNode c : V.get("simulateErrors")) {
            RdkErrors.DecodedSimulateError d = RdkErrors.decodeSimulateError(c.get("text").asText());
            String t = c.get("text").asText();
            assertEquals(c.path("codespace").asText(""), d.codespace, t);
            assertEquals(c.path("code").asInt(0), d.code, t);
            assertEquals(c.get("kind").asText(), d.kind, t);
            if (c.has("detail")) {
                assertEquals(c.get("detail").asText(), d.detail, t);
            }
        }
        assertEquals("pqc_proof_of_possession", RdkErrors.decodeRdkTxError(231, "pqc", "x").kind);

        for (JsonNode cs : V.get("burnEvents")) {
            List<Events.RawEvent> events = new ArrayList<>();
            for (JsonNode e : cs.get("events")) {
                List<Events.EventAttribute> attrs = new ArrayList<>();
                for (JsonNode a : e.get("attributes")) {
                    attrs.add(new Events.EventAttribute(a.get("key").asText(), a.get("value").asText()));
                }
                events.add(new Events.RawEvent(e.get("type").asText(), attrs));
            }
            List<Events.RollupCreationBurn> got = Events.parseRollupCreationBurns(events);
            JsonNode want = cs.get("burns");
            assertEquals(want.size(), got.size(), cs.get("name").asText());
            for (int i = 0; i < got.size(); i++) {
                assertEquals(want.get(i).get("amountUqor").asText(), got.get(i).amountUqor);
                assertEquals(want.get(i).get("rollupId").asText(), got.get(i).rollupId);
                assertEquals(want.get(i).get("msgIndex").asText(), got.get(i).msgIndex);
                assertEquals(want.get(i).get("named").asBoolean(), got.get(i).named);
            }
        }
    }

    @Test
    void viewsReadRewardFields() {
        Views.ParamsView p = Views.mapParamsView(Map.of("prover_reward_bps", "1500", "batch_rewards_off", false));
        assertEquals(1500L, p.proverRewardBps);
        assertEquals(null, p.proposerRewardBps);
        assertEquals(Boolean.FALSE, p.batchRewardsOff);
        assertEquals("4242", Views.mapRollupView(Map.of("batch_reward_pool", "4242")).batchRewardPool);
        Views.BatchView b = Views.mapBatchView(Map.of("reward_claim", "3794"));
        assertEquals("3794", b.rewardClaim);
        assertEquals("0", b.rewardPaid);
    }

    @Test
    void resendDecisions() {
        assertEquals(Resend.Status.INCLUDED, Resend.decide("ab", true, null, 3L).status);
        assertEquals(Resend.Status.SEQUENCE_USED, Resend.decide("ab", false, 4L, 3L).status);
        assertEquals(Resend.Status.SAFE_TO_RESEND, Resend.decide("ab", false, 3L, 3L).status);
        assertEquals(Resend.Status.UNKNOWN, Resend.decide("ab", false, 3L, null).status);
    }

    // ---- client paths against a scripted node ----

    private static final String MNEMONIC =
            "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    private static RdkTxClient hybrid(MockTransport t) {
        Account a = Accounts.deriveNativeAccount(MNEMONIC, 0);
        PqcKeypair kp = Authenticator.derivePqcCanonical(a.address, MNEMONIC);
        HybridSigningOptions opts = new HybridSigningOptions(kp, true).signBytesVersion(SignBytes.Mode.V2);
        return new RdkTxClient(a, "qorechain-diana", new RestClient("https://rest.example", t), opts);
    }

    private static TxParams params() {
        TxParams p = new TxParams();
        p.accountNumber = 1;
        p.sequence = 5;
        return p;
    }

    @Test
    void alreadyRegisteredWithAnotherKeyNamesRotation() {
        MockTransport t = new MockTransport(req -> {
            if (req.url.endsWith("/cosmos/tx/v1beta1/txs")) {
                return new Transport.Response(200, "{\"tx_response\":{\"code\":7,\"codespace\":\"pqc\",\"raw_log\":\"x\"}}");
            }
            if (req.url.contains("/qorechain/pqc/v1/account/")) {
                return new Transport.Response(200, "{\"account\":{\"public_key\":\"AAEC\"}}");
            }
            return null;
        });
        RdkTxClient c = hybrid(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> c.broadcast(msgs, params()));
        assertTrue(e.getMessage().contains("MsgRotatePQCKey"), e.getMessage());
    }

    @Test
    void popRefusalIsExplained() {
        MockTransport t = new MockTransport(req -> req.url.endsWith("/cosmos/tx/v1beta1/txs")
                ? new Transport.Response(200, "{\"tx_response\":{\"code\":231,\"codespace\":\"pqc\",\"raw_log\":\"x\"}}")
                : null);
        RdkTxClient c = hybrid(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> c.broadcast(msgs, params()));
        assertTrue(e.getMessage().contains("do not retry in a loop"), e.getMessage());
        assertTrue(e.getMessage().contains("A missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee."), e.getMessage());
    }

    @Test
    void broadcastTimeoutIsUncertainAndResendIsChecked() {
        MockTransport t = new MockTransport(req -> {
            if ("POST".equals(req.method) && req.url.endsWith("/cosmos/tx/v1beta1/txs")) {
                throw new RuntimeException("timed out");
            }
            if (req.url.contains("/cosmos/auth/v1beta1/accounts/")) {
                return new Transport.Response(200, "{\"account\":{\"sequence\":\"5\"}}");
            }
            return null;
        });
        Account a = Accounts.deriveNativeAccount(MNEMONIC, 0);
        RdkTxClient c = new RdkTxClient(a, "qorechain-diana", new RestClient("https://rest.example", t));
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        Resend.BroadcastUncertainException e =
                assertThrows(Resend.BroadcastUncertainException.class, () -> c.broadcast(msgs, params()));
        assertEquals(5L, e.signedSequence);
        assertEquals(64, e.txHash.length());
        Resend.Check check = c.checkBeforeResend(e.txHash, e.signedSequence);
        assertEquals(Resend.Status.SAFE_TO_RESEND, check.status);
        assertFalse(check.txHash.isEmpty());
    }

    @Test
    void keyStructureRuleV2ChainVectors() throws Exception {
        JsonNode f;
        try (java.io.InputStream in = V330Test.class.getResourceAsStream("/key-structure-v2.json")) {
            f = new com.fasterxml.jackson.databind.ObjectMapper().readTree(in);
        }
        assertEquals(f.get("probeMessage").asText(), new String(PqcKeys.KEY_STRUCTURE_PROBE_MESSAGE, java.nio.charset.StandardCharsets.US_ASCII));
        java.util.function.Predicate<JsonNode> truth = n -> n.isBoolean() ? n.asBoolean() : "True".equals(n.asText());
        for (JsonNode v : f.get("vectors")) {
            String name = v.get("Name").asText();
            byte[] pk = java.util.HexFormat.of().parseHex(v.get("PublicKey").asText());
            boolean kem = "ML-KEM-1024".equals(v.get("Algorithm").asText());
            boolean v1 = kem ? PqcKeys.isWeakMlKemPublicKeyV1(pk) : PqcKeys.isWeakMlDsaPublicKeyV1(pk);
            boolean v2 = kem ? PqcKeys.isWeakMlKemPublicKey(pk) : PqcKeys.isWeakMlDsaPublicKey(pk);
            assertEquals(truth.test(v.get("WeakV1")), v1, name);
            assertEquals(truth.test(v.get("WeakV2")), v2, name);
            if (v.has("ProbeForgerySha256")) {
                byte[] forgery = PqcKeys.trivialForgeryMlDsa87(pk, PqcKeys.KEY_STRUCTURE_PROBE_MESSAGE);
                byte[] sum = java.security.MessageDigest.getInstance("SHA-256").digest(forgery);
                assertEquals(v.get("ProbeForgerySha256").asText(), java.util.HexFormat.of().formatHex(sum), name);
                assertEquals(truth.test(v.get("ProbeForgeryVerifies")), PqcKeys.trivialForgeryVerifiesMlDsa87(pk), name);
            }
        }
    }

    // ---- automatic gas when a broadcast names no fee ----

    private static RdkTxClient registered(MockTransport t) {
        Account a = Accounts.deriveNativeAccount(MNEMONIC, 0);
        PqcKeypair kp = Authenticator.derivePqcCanonical(a.address, MNEMONIC);
        HybridSigningOptions opts = new HybridSigningOptions(kp, false).signBytesVersion(SignBytes.Mode.V2);
        return new RdkTxClient(a, "qorechain-diana", new RestClient("https://rest.example", t), opts);
    }

    private static List<String> postedTxs(MockTransport t) throws Exception {
        List<String> out = new ArrayList<>();
        for (Transport.Request r : t.requests) {
            if ("POST".equals(r.method) && r.url.endsWith("/cosmos/tx/v1beta1/txs")) {
                out.add(new ObjectMapper().readTree(r.body).get("tx_bytes").asText());
            }
        }
        return out;
    }

    private static MockTransport node(int simStatus, String simBody) {
        return new MockTransport(req -> {
            if (req.url.endsWith("/cosmos/tx/v1beta1/simulate") && simStatus != 0) {
                return new Transport.Response(simStatus, simBody);
            }
            if (req.url.endsWith("/cosmos/tx/v1beta1/txs")) {
                return new Transport.Response(200, "{\"tx_response\":{\"code\":0,\"txhash\":\"AB\"}}");
            }
            return null;
        });
    }

    private static String signedWith(RdkTxClient c, List<Msg> msgs, long gas) {
        TxParams p = params();
        p.fee = Fees.minimumFee(gas);
        return java.util.Base64.getEncoder().encodeToString(c.sign(msgs, p));
    }

    @Test
    void noFeeUsesSimulatedGasTimes1point4AtTheFloor() throws Exception {
        MockTransport t = node(200, "{\"gas_info\":{\"gas_used\":\"250000\"}}");
        RdkTxClient c = registered(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        c.broadcast(msgs, params());
        assertEquals(List.of(signedWith(c, msgs, 350_000)), postedTxs(t));
    }

    @Test
    void explicitFeeIsNotSimulated() throws Exception {
        MockTransport t = node(200, "{\"gas_info\":{\"gas_used\":\"250000\"}}");
        RdkTxClient c = registered(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        TxParams p = params();
        p.fee = Fees.minimumFee(300_000);
        c.broadcast(msgs, p);
        assertTrue(t.requests.stream().noneMatch(r -> r.url.endsWith("/simulate")));
        assertEquals(List.of(signedWith(c, msgs, 300_000)), postedTxs(t));
    }

    @Test
    void noEstimateKeepsTheDefaultFee() throws Exception {
        MockTransport t = node(0, "");
        RdkTxClient c = registered(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        c.broadcast(msgs, params());
        assertEquals(List.of(signedWith(c, msgs, 200_000)), postedTxs(t));
    }

    @Test
    void refusedSimulationSendsNothing() throws Exception {
        MockTransport t = node(400, "{\"code\":6,\"message\":\"rpc error: code = Unknown desc = failed to execute message; message index: 0: batch index 400 outside the commitment window 1..16: invalid batch reward commitment [cosmossdk.io/errors@v1.0.2/errors.go:155] with gas used: '103352': unknown request\"}");
        RdkTxClient c = registered(t);
        List<Msg> msgs = List.of(c.claimBatchReward("r", 1));
        RdkErrors.DecodedSimulateError e =
                assertThrows(RdkErrors.DecodedSimulateError.class, () -> c.broadcast(msgs, params()));
        assertEquals(57, e.code);
        assertTrue(postedTxs(t).isEmpty());
    }
}
