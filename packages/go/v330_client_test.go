package rdk

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"os"
	"strings"
	"testing"
)

type v330Fixture struct {
	RewardCommitments []struct {
		Name      string            `json:"name"`
		ChainID   string            `json:"chainId"`
		Committer string            `json:"committer"`
		Batch     map[string]string `json:"batch"`
		Content   string            `json:"contentHash"`
		Commit    string            `json:"commitment"`
	} `json:"rewardCommitments"`
	Messages map[string]struct {
		Claimer    string            `json:"claimer"`
		RollupID   string            `json:"rollupId"`
		BatchIndex string            `json:"batchIndex"`
		Bytes      string            `json:"bytes"`
		Input      map[string]string `json:"input"`
	} `json:"messages"`
	Shares []struct {
		Fee   string `json:"fee"`
		Bps   int64  `json:"bps"`
		Share string `json:"share"`
	} `json:"shares"`
	ExpectedReward struct {
		Posts      []uint64 `json:"posts"`
		Bps        int64    `json:"bps"`
		FeePerByte uint64   `json:"feePerByte"`
		Reward     string   `json:"reward"`
	} `json:"expectedReward"`
	KeyStructure []struct {
		Name      string `json:"name"`
		Algo      string `json:"algo"`
		PublicKey string `json:"publicKey"`
		Weak      bool   `json:"weak"`
	} `json:"keyStructure"`
	Fees []struct {
		Gas uint64 `json:"gas"`
		Fee string `json:"fee"`
	} `json:"fees"`
	SimulateErrors []struct {
		Text      string `json:"text"`
		Codespace string `json:"codespace"`
		Code      uint32 `json:"code"`
		Kind      string `json:"kind"`
		Detail    string `json:"detail"`
	} `json:"simulateErrors"`
	BurnEvents []struct {
		Name   string               `json:"name"`
		Events []RawEvent           `json:"events"`
		Burns  []RollupCreationBurn `json:"burns"`
	} `json:"burnEvents"`
}

func loadV330(t *testing.T) v330Fixture {
	t.Helper()
	raw, err := os.ReadFile("testdata/v330client.json")
	if err != nil {
		t.Fatal(err)
	}
	var f v330Fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

func hx(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func u64(t *testing.T, s string) uint64 {
	t.Helper()
	n, ok := new(big.Int).SetString(s, 10)
	if !ok || !n.IsUint64() {
		t.Fatalf("bad uint64 %q", s)
	}
	return n.Uint64()
}

func batchFrom(t *testing.T, b map[string]string) MsgSubmitBatch {
	return MsgSubmitBatch{
		RollupID: b["rollupId"], BatchIndex: u64(t, b["batchIndex"]),
		StateRoot: hx(t, b["stateRoot"]), PrevStateRoot: hx(t, b["prevStateRoot"]),
		TxCount: u64(t, b["txCount"]), DataHash: hx(t, b["dataHash"]), Proof: hx(t, b["proof"]),
		WithdrawalsRoot: hx(t, b["withdrawalsRoot"]), AnchorSignature: hx(t, b["anchorSignature"]),
		ValidatorSetHash: hx(t, b["validatorSetHash"]), InboxEnd: u64(t, b["inboxEnd"]),
	}
}

func TestV330RewardVectors(t *testing.T) {
	f := loadV330(t)
	for _, c := range f.RewardCommitments {
		b := batchFrom(t, c.Batch)
		content, err := BatchContentHash(b)
		if err != nil || hex.EncodeToString(content[:]) != c.Content {
			t.Errorf("%s: content hash %x %v", c.Name, content, err)
		}
		commit, err := BatchRewardCommitment(c.ChainID, b, c.Committer)
		if err != nil || hex.EncodeToString(commit[:]) != c.Commit {
			t.Errorf("%s: commitment %x %v", c.Name, commit, err)
		}
	}
	if _, err := BatchRewardCommitment(strings.Repeat("c", 70000), MsgSubmitBatch{RollupID: "r"}, "q"); err == nil {
		t.Error("an over-long chain id was accepted")
	}

	core := f.RewardCommitments[0]
	batch := batchFrom(t, core.Batch)
	commitMsg, err := NewMsgCommitBatchReward(core.Committer, core.ChainID, batch)
	if err != nil || hex.EncodeToString(commitMsg.Marshal()) != f.Messages["MsgCommitBatchReward"].Bytes {
		t.Errorf("MsgCommitBatchReward bytes %x %v", commitMsg.Marshal(), err)
	}
	if commitMsg.TypeURL() != "/qorechain.rdk.v1.MsgCommitBatchReward" {
		t.Error(commitMsg.TypeURL())
	}
	c := f.Messages["MsgClaimBatchReward"]
	claim := MsgClaimBatchReward{Claimer: c.Claimer, RollupID: c.RollupID, BatchIndex: u64(t, c.BatchIndex)}
	if hex.EncodeToString(claim.Marshal()) != c.Bytes || claim.TypeURL() != "/qorechain.rdk.v1.MsgClaimBatchReward" {
		t.Errorf("MsgClaimBatchReward bytes %x", claim.Marshal())
	}
	for _, name := range []string{"MsgSubmitBatchRewardTo", "MsgSubmitBatchNoRewardTo"} {
		in := f.Messages[name].Input
		m := MsgSubmitBatch{
			Sequencer: in["creator"], RollupID: in["rollupId"], BatchIndex: u64(t, in["batchIndex"]),
			StateRoot: hx(t, in["stateRoot"]), PrevStateRoot: hx(t, in["prevStateRoot"]), TxCount: u64(t, in["txCount"]),
			DataHash: hx(t, in["dataHash"]), Proof: hx(t, in["proof"]), InboxEnd: u64(t, in["inboxEnd"]), RewardTo: in["rewardTo"],
		}
		if hex.EncodeToString(m.Marshal()) != f.Messages[name].Bytes {
			t.Errorf("%s bytes %x", name, m.Marshal())
		}
	}
	var resp MsgClaimBatchRewardResponse
	if err := resp.Unmarshal(MsgClaimBatchRewardResponse{Paid: 3794}.Marshal()); err != nil || resp.Paid != 3794 {
		t.Errorf("claim response %v %d", err, resp.Paid)
	}

	for _, s := range f.Shares {
		fee, _ := new(big.Int).SetString(s.Fee, 10)
		if got := BatchRewardShare(fee, s.Bps).String(); got != s.Share {
			t.Errorf("share(%s, %d) = %s, want %s", s.Fee, s.Bps, got, s.Share)
		}
	}
	e := f.ExpectedReward
	if got := ExpectedBatchReward(e.Posts, e.Bps, e.FeePerByte).String(); got != e.Reward {
		t.Errorf("expected reward %s, want %s", got, e.Reward)
	}
}

func TestV330KeyStructureFeesErrorsBurns(t *testing.T) {
	f := loadV330(t)
	for _, k := range f.KeyStructure {
		pk := hx(t, k.PublicKey)
		weak := IsWeakMLDSAPublicKeyV1(pk)
		if k.Algo == "mlkem1024" {
			weak = IsWeakMLKEMPublicKeyV1(pk)
		}
		if weak != k.Weak {
			t.Errorf("%s: weak = %v, want %v", k.Name, weak, k.Weak)
		}
	}
	for _, fe := range f.Fees {
		if got := MinimumFeeAmount(fe.Gas); got != u64(t, fe.Fee) {
			t.Errorf("fee(%d) = %d, want %s", fe.Gas, got, fe.Fee)
		}
	}
	if d := DefaultFee(0); d.GasLimit != 200000 || d.Amount[0].Amount != "20000" {
		t.Errorf("default fee %+v", d)
	}
	for _, c := range f.SimulateErrors {
		d := DecodeSimulateError(c.Text)
		if d.Codespace != c.Codespace || d.Code != c.Code || d.Kind != c.Kind || d.Detail != c.Detail {
			t.Errorf("%q: got %s %d %s %q", c.Text, d.Codespace, d.Code, d.Kind, d.Detail)
		}
	}
	for _, c := range f.BurnEvents {
		got := ParseRollupCreationBurns(c.Events)
		a, _ := json.Marshal(got)
		b, _ := json.Marshal(c.Burns)
		if string(a) != string(b) {
			t.Errorf("%s: %s, want %s", c.Name, a, b)
		}
	}
}

func TestV330ResendCheck(t *testing.T) {
	ctx := context.Background()
	l := func(found bool, seq uint64) ResendLookup {
		return ResendLookup{
			FindTx:          func(context.Context, string) (bool, uint32, int64, error) { return found, 0, 9, nil },
			CurrentSequence: func(context.Context, string) (uint64, error) { return seq, nil },
		}
	}
	for _, c := range []struct {
		found  bool
		seq    uint64
		hasSeq bool
		want   ResendStatus
	}{{true, 6, true, ResendIncluded}, {false, 6, true, ResendSequenceUsed}, {false, 5, true, ResendSafe}, {false, 5, false, ResendUnknown}} {
		got, err := CheckBeforeResend(ctx, l(c.found, c.seq), "a", "AB", 5, c.hasSeq)
		if err != nil || got.Status != c.want {
			t.Errorf("%+v: %s %v", c, got.Status, err)
		}
	}
}

func TestV330RegistrationPaths(t *testing.T) {
	fastRegistrationPolling(t)
	t.Run("already registered with another key stops", func(t *testing.T) {
		m := &mockRest{responses: []string{`{"tx_response":{"code":7,"codespace":"pqc","txhash":"REG"}}`}, pqcKey: make([]byte, 2592)}
		m.pqcKey[0] = 1
		tx, msgs, params, _, _ := keylessTxClient(t, m)
		_, err := tx.Broadcast(context.Background(), msgs, params)
		if err == nil || !strings.Contains(err.Error(), "MsgRotatePQCKey") {
			t.Fatalf("expected the rotate-path error, got %v", err)
		}
		if len(m.broadcast) != 1 {
			t.Errorf("nothing may follow, got %d broadcasts", len(m.broadcast))
		}
	})
	t.Run("already registered with this key goes on", func(t *testing.T) {
		m := &mockRest{responses: []string{`{"tx_response":{"code":7,"codespace":"pqc","txhash":"REG"}}`}}
		tx, msgs, params, kp, _ := keylessTxClient(t, m)
		m.pqcKey = kp.PublicKey
		if _, err := tx.Broadcast(context.Background(), msgs, params); err != nil {
			t.Fatal(err)
		}
		if len(m.broadcast) != 2 {
			t.Errorf("expected registration then transaction, got %d", len(m.broadcast))
		}
	})
	t.Run("refused proof of possession is explained", func(t *testing.T) {
		m := &mockRest{responses: []string{`{"tx_response":{"code":231,"codespace":"pqc","txhash":"REG"}}`}}
		tx, msgs, params, _, _ := keylessTxClient(t, m)
		_, err := tx.Broadcast(context.Background(), msgs, params)
		if err == nil || !strings.Contains(err.Error(), "A missing proof is refused in CheckTx with no fee charged; an invalid proof that reaches a block costs the fee.") || !strings.Contains(err.Error(), "do not retry in a loop") {
			t.Fatalf("got %v", err)
		}
		if len(m.broadcast) != 1 {
			t.Errorf("no retry: got %d broadcasts", len(m.broadcast))
		}
	})
}

// timeoutDoer fails every broadcast as a network timeout would.
type timeoutDoer struct {
	*mockRest
	acctSeq string
}

func (d *timeoutDoer) Do(req *http.Request) (*http.Response, error) {
	if req.URL.Path == "/cosmos/tx/v1beta1/txs" {
		_, _ = d.mockRest.Do(req)
		return nil, errors.New("read tcp: i/o timeout")
	}
	if strings.HasPrefix(req.URL.Path, "/cosmos/auth/v1beta1/accounts/") {
		return &http.Response{StatusCode: 200, Body: ioNop(`{"account":{"account_number":"1","sequence":"` + d.acctSeq + `"}}`), Header: http.Header{}, Request: req}, nil
	}
	return d.mockRest.Do(req)
}

func TestV330BroadcastTimeoutIsUncertain(t *testing.T) {
	acc, kp, msgs, params, h := goldenHybridInput(t)
	d := &timeoutDoer{mockRest: &mockRest{}, acctSeq: "0"}
	client := NewRdkClient(RdkClientOptions{Network: "testnet", Endpoints: &Endpoints{Rest: "http://rest.test"}, HTTP: d})
	client.Network.ChainID = h.ChainID
	tx := client.ConnectTx(acc, &HybridOptions{PqcKeypair: kp, SignBytesVersion: SignBytesV2})
	_, err := tx.Broadcast(context.Background(), msgs, params)
	var u *BroadcastUncertainError
	if !errors.As(err, &u) {
		t.Fatalf("expected BroadcastUncertainError, got %v", err)
	}
	sum := sha256.Sum256(d.broadcast[0])
	if u.TxHash != strings.ToUpper(hex.EncodeToString(sum[:])) || u.SignedSequence != params.Sequence || !u.HasSequence {
		t.Errorf("hash/sequence: %+v", u)
	}
	if len(d.broadcast) != 1 {
		t.Errorf("an unknown outcome must not be retried, got %d broadcasts", len(d.broadcast))
	}
	d.acctSeq = itoaU(params.Sequence)
	check, err := tx.CheckBeforeResend(context.Background(), u)
	if err != nil || check.Status != ResendSafe {
		t.Errorf("check: %+v %v", check, err)
	}
	d.acctSeq = itoaU(params.Sequence + 1)
	check, _ = tx.CheckBeforeResend(context.Background(), u)
	if check.Status != ResendSequenceUsed {
		t.Errorf("check after the sequence moved: %+v", check)
	}
}

func itoaU(v uint64) string { return new(big.Int).SetUint64(v).String() }

func ioNop(s string) *nopBody { return &nopBody{strings.NewReader(s)} }

type nopBody struct{ *strings.Reader }

func (nopBody) Close() error { return nil }

func TestKeyStructureRuleV2ChainVectors(t *testing.T) {
	raw, err := os.ReadFile("testdata/key-structure-v2.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		ProbeMessage string                   `json:"probeMessage"`
		Vectors      []map[string]interface{} `json:"vectors"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if string(KeyStructureProbeMessage) != f.ProbeMessage {
		t.Fatalf("probe message %q", KeyStructureProbeMessage)
	}
	truth := func(v interface{}) bool { return v == true || v == "True" }
	for _, v := range f.Vectors {
		name := v["Name"].(string)
		pk, err := hex.DecodeString(v["PublicKey"].(string))
		if err != nil {
			t.Fatal(err)
		}
		kem := v["Algorithm"] == "ML-KEM-1024"
		v1, v2 := IsWeakMLDSAPublicKeyV1(pk), IsWeakMLDSAPublicKey(pk)
		if kem {
			v1, v2 = IsWeakMLKEMPublicKeyV1(pk), IsWeakMLKEMPublicKey(pk)
		}
		if v1 != truth(v["WeakV1"]) || v2 != truth(v["WeakV2"]) {
			t.Errorf("%s: v1 %v v2 %v, want %v %v", name, v1, v2, v["WeakV1"], v["WeakV2"])
		}
		if want, ok := v["ProbeForgerySha256"].(string); ok {
			sum := sha256.Sum256(TrivialForgeryMLDSA87(pk, KeyStructureProbeMessage))
			if hex.EncodeToString(sum[:]) != want {
				t.Errorf("%s: forgery bytes differ", name)
			}
			if TrivialForgeryVerifiesMLDSA87(pk) != truth(v["ProbeForgeryVerifies"]) {
				t.Errorf("%s: forgery verifies = %v", name, !truth(v["ProbeForgeryVerifies"]))
			}
		}
	}
}
