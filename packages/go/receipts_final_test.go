package rdk

import (
	"context"
	"encoding/hex"
	"strings"
	"testing"

	pqc "github.com/qorechain/qorechain-pqc/go"
)

// finalReceiptClient serves batches with status and one creator-signed anchor
// at anchorHeight, all carrying the same state root.
func finalReceiptClient(t *testing.T, status string, anchorHeight uint64) (*RdkClient, func()) {
	t.Helper()
	const (
		layerID   = "layer-rollup-1"
		stateRoot = "98d658fb28540a2eca2a8a5930c309a9c37f89979d48d025a72c36a77a74510d"
		vsh       = "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899"
		creator   = "qor1creator0000000000000000000000000000000"
	)
	pub, sec, err := pqc.MLDSA87.Keygen()
	if err != nil {
		t.Fatalf("keygen: %v", err)
	}
	sig, err := pqc.MLDSA87.Sign(sec, AnchorSignBytes(layerID, anchorHeight, stateRoot, vsh))
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	srv := receiptTestServerAt(t, layerID, stateRoot, vsh, creator, hex.EncodeToString(pub), sig, status, anchorHeight)
	return NewRdkClient(RdkClientOptions{Endpoints: &Endpoints{Rest: srv.URL}, HTTP: srv.Client()}), srv.Close
}

func TestReceiptForUnfinalizedBatchIsPending(t *testing.T) {
	ctx := context.Background()
	for _, status := range []string{"submitted", "challenged"} {
		client, done := finalReceiptClient(t, status, 3)
		receipt, err := BuildSettlementReceipt(ctx, client, "r", 3)
		if err != nil {
			t.Fatalf("%s: build: %v", status, err)
		}
		v := VerifySettlementReceipt(ctx, receipt, "", client)
		done()
		if v.Valid || !v.Pending || v.BatchStatus != status || v.Checks.BatchFinalized || !v.Checks.PqcSignature || v.VerifiedReceipt != nil {
			t.Fatalf("%s: want pending, not valid; got %+v", status, v)
		}
	}
	client, done := finalReceiptClient(t, "finalized", 3)
	defer done()
	receipt, err := BuildSettlementReceipt(ctx, client, "r", 3)
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	if v := VerifySettlementReceipt(ctx, receipt, "", client); !v.Valid || v.Pending || !v.Checks.BatchFinalized {
		t.Fatalf("finalized batch: want valid, got %+v", v)
	}
}

func TestReceiptForRejectedBatchIsNeverValid(t *testing.T) {
	ctx := context.Background()
	good, done := finalReceiptClient(t, "finalized", 3)
	receipt, err := BuildSettlementReceipt(ctx, good, "r", 3)
	done()
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	client, done := finalReceiptClient(t, "rejected", 3)
	defer done()
	// The fixture re-keys per server, so carry the rejected server's signature over.
	anchors, err := client.Rest.GetAnchors(ctx, receipt.LayerID)
	if err != nil || len(anchors) != 1 {
		t.Fatalf("anchors: %v", err)
	}
	receipt.PqcSignature = anchors[0].PqcSignature
	v := VerifySettlementReceipt(ctx, receipt, "", client)
	if v.Valid || v.Pending || !strings.Contains(v.Reason, "rejected") {
		t.Fatalf("rejected batch: want refused, got %+v", v)
	}
	if _, err := BuildSettlementReceipt(ctx, client, "r", 3); err == nil || !strings.Contains(err.Error(), "rejected") {
		t.Fatalf("build for a rejected batch: want an error, got %v", err)
	}
}

func TestReceiptDoesNotBorrowAnotherBatchsAnchor(t *testing.T) {
	ctx := context.Background()
	// Batches 3 and 9 share a state root; only batch 9 is anchored.
	client, done := finalReceiptClient(t, "finalized", 9)
	defer done()
	if _, err := BuildSettlementReceipt(ctx, client, "r", 3); err == nil {
		t.Fatal("built a receipt for batch 3 from batch 9's anchor")
	}
	receipt, err := BuildSettlementReceipt(ctx, client, "r", 9)
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	receipt.BatchIndex = 3
	if v := VerifySettlementReceipt(ctx, receipt, "", client); v.Valid || v.Checks.AnchorOnChain {
		t.Fatalf("relabelled receipt: want refused, got %+v", v)
	}
}
