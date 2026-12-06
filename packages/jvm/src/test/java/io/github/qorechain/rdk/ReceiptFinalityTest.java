package io.github.qorechain.rdk;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.qorechain.rdk.client.RdkClient;
import io.github.qorechain.rdk.client.Transport;
import io.github.qorechain.rdk.receipts.Receipts;
import io.github.qorechain.rdk.receipts.Receipts.ReceiptVerification;
import io.github.qorechain.rdk.receipts.Receipts.SettlementReceipt;
import io.github.qorechain.rdk.util.Bytes;
import network.qorechain.pqc.Pqc;
import org.junit.jupiter.api.Test;

/** A receipt is valid only for a finalized batch, bound to the batch's own anchor. */
class ReceiptFinalityTest {
    private static final String STATE_ROOT =
            "98d658fb28540a2eca2a8a5930c309a9c37f89979d48d025a72c36a77a74510d";
    private static final String VSH =
            "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899";
    private static final String CREATOR = "qor1creator";
    private static final byte[][] KP = Pqc.mldsaKeygen("ml-dsa-87");

    /** Every batch has {@code status} and the same root; one creator-signed anchor sits at {@code anchorHeight}. */
    private static RdkClient chain(String status, long anchorHeight) {
        String sigHex =
                Bytes.bytesToHex(
                        Pqc.mldsaSign(
                                "ml-dsa-87", KP[1], Receipts.anchorSignBytes("layer-r1", anchorHeight, STATE_ROOT, VSH)));
        Transport t =
                req -> {
                    if (req.url.contains("/qorechain/rdk/v1/rollup/")) {
                        return new Transport.Response(
                                200,
                                "{\"rollup\":{\"rollup_id\":\"r1\",\"creator\":\"" + CREATOR
                                        + "\",\"status\":\"active\",\"layer_id\":\"layer-r1\"}}");
                    }
                    if (req.url.contains("/qorechain/rdk/v1/batch/")) {
                        String idx = req.url.substring(req.url.lastIndexOf('/') + 1);
                        return new Transport.Response(
                                200,
                                "{\"batch\":{\"rollup_id\":\"r1\",\"batch_index\":" + idx + ",\"status\":\"" + status
                                        + "\",\"state_root\":\"" + STATE_ROOT + "\"}}");
                    }
                    if (req.url.contains("/qorechain/multilayer/v1/anchors/")) {
                        return new Transport.Response(
                                200,
                                "{\"anchors\":[{\"layer_id\":\"layer-r1\",\"layer_height\":" + anchorHeight
                                        + ",\"state_root\":\"" + STATE_ROOT + "\",\"validator_set_hash\":\"" + VSH
                                        + "\",\"main_chain_height\":1000,\"anchored_at\":123,"
                                        + "\"pqc_aggregate_signature\":\"" + sigHex
                                        + "\",\"transaction_count\":5}]}");
                    }
                    if (req.url.contains("/qorechain/multilayer/v1/anchor/")) {
                        return new Transport.Response(
                                200,
                                "{\"anchor\":{\"layer_id\":\"layer-r1\",\"layer_height\":" + anchorHeight
                                        + ",\"state_root\":\"" + STATE_ROOT + "\"}}");
                    }
                    if (req.url.contains("/qorechain/pqc/v1/account/")) {
                        return new Transport.Response(
                                200,
                                "{\"account\":{\"address\":\"" + CREATOR + "\",\"public_key\":\""
                                        + Bytes.bytesToHex(KP[0])
                                        + "\",\"algorithm_id\":1,\"algorithm_name\":\"ML-DSA-87\"}}");
                    }
                    return new Transport.Response(404, "{}");
                };
        RdkClient.Options opts = new RdkClient.Options();
        opts.transport = t;
        return new RdkClient(opts);
    }

    @Test
    void aReceiptForABatchInItsChallengeWindowIsPendingNotValid() {
        for (String status : new String[] {"submitted", "challenged"}) {
            RdkClient c = chain(status, 3);
            ReceiptVerification v = Receipts.verifySettlementReceipt(Receipts.buildSettlementReceipt(c, "r1", 3), c);
            assertFalse(v.valid, status);
            assertTrue(v.pending, status);
            assertEquals(status, v.batchStatus);
            assertTrue(v.checks.pqcSignature);
            assertFalse(v.checks.batchFinalized);
            assertNull(v.verifiedReceipt);
        }
        RdkClient done = chain("finalized", 3);
        ReceiptVerification v = Receipts.verifySettlementReceipt(Receipts.buildSettlementReceipt(done, "r1", 3), done);
        assertTrue(v.valid);
        assertFalse(v.pending);
        assertTrue(v.checks.batchFinalized);
    }

    @Test
    void aReceiptForARejectedBatchIsNeverValidAndNoneIsBuilt() {
        SettlementReceipt good = Receipts.buildSettlementReceipt(chain("finalized", 3), "r1", 3);
        RdkClient c = chain("rejected", 3);
        ReceiptVerification v = Receipts.verifySettlementReceipt(good, c);
        assertFalse(v.valid);
        assertFalse(v.pending);
        assertTrue(v.reason.contains("rejected"), v.reason);
        assertThrows(RuntimeException.class, () -> Receipts.buildSettlementReceipt(c, "r1", 3));
    }

    @Test
    void anotherBatchsAnchorWithTheSameRootDoesNotCoverThisBatch() {
        // Batches 3 and 9 share a state root; only batch 9 is anchored.
        RdkClient c = chain("finalized", 9);
        assertThrows(RuntimeException.class, () -> Receipts.buildSettlementReceipt(c, "r1", 3));
        SettlementReceipt borrowed = Receipts.buildSettlementReceipt(c, "r1", 9);
        borrowed.batchIndex = 3;
        ReceiptVerification v = Receipts.verifySettlementReceipt(borrowed, c);
        assertFalse(v.valid);
        assertFalse(v.checks.anchorOnChain);
    }
}
