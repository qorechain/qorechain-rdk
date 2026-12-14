package rdk

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"math/big"
)

// Batch rewards for based rollups (chain v3.3.0+, rdk-batch-rewards).
//
// A based rollup holds part of every post's data fee for the batches that
// consume it: the prover share on a zk rollup, the proposer share on any
// other. The reward of a batch is paid to the account that committed to that
// exact batch with MsgCommitBatchReward in an EARLIER block and that the
// batch's MsgSubmitBatch.RewardTo names. A batch nobody committed to settles
// normally but pays nobody. The commitment binds the chain id, the batch's
// full content and the committer.

const (
	// DefaultProverRewardBps is the default prover share of a based zk
	// rollup's data fees, in basis points.
	DefaultProverRewardBps = 1000
	// DefaultProposerRewardBps is the default proposer share of a based
	// rollup without a validity proof.
	DefaultProposerRewardBps = 1000
	// MaxBatchRewardBps is the highest share the chain accepts.
	MaxBatchRewardBps = 5000
	// MinBillablePostBytes is the least a post is billed for.
	MinBillablePostBytes = 1024
	// DefaultPostedDataFeePerByte is the default data fee per billable byte, uqor.
	DefaultPostedDataFeePerByte = 10
	// MaxBatchRewardCommitAhead is how far ahead of the next batch index a
	// commitment may be made.
	MaxBatchRewardCommitAhead = 16
)

const (
	batchContentDomain = "qorechain-rdk-batch-content-v1"
	batchRewardDomain  = "qorechain-rdk-batch-reward-v1"
)

// PostedDataFee is the fee of a post of size bytes at feePerByte uqor per
// billable byte (at least MinBillablePostBytes are billed).
func PostedDataFee(size, feePerByte uint64) *big.Int {
	if size < MinBillablePostBytes {
		size = MinBillablePostBytes
	}
	return new(big.Int).Mul(new(big.Int).SetUint64(size), new(big.Int).SetUint64(feePerByte))
}

// BatchRewardShare is the part of fee held for a batch reward at bps basis
// points, rounded down as the chain does (bps is clamped to 0..MaxBatchRewardBps).
func BatchRewardShare(fee *big.Int, bps int64) *big.Int {
	if bps < 0 {
		bps = 0
	}
	if bps > MaxBatchRewardBps {
		bps = MaxBatchRewardBps
	}
	out := new(big.Int).Mul(fee, big.NewInt(bps))
	return out.Quo(out, big.NewInt(10000))
}

// BatchRewardBps is the share, in basis points, a post on a rollup holds for
// batch rewards: none unless the rollup is based; the prover share on a zk
// rollup, the proposer share on any other. Nil params fields mean the defaults.
func BatchRewardBps(proverBps, proposerBps *int64, rewardsOff bool, settlementMode, sequencing string) int64 {
	if sequencing != "based" || rewardsOff {
		return 0
	}
	if settlementMode == "zk" {
		if proverBps != nil {
			return *proverBps
		}
		return DefaultProverRewardBps
	}
	if proposerBps != nil {
		return *proposerBps
	}
	return DefaultProposerRewardBps
}

// ExpectedBatchReward is the reward a batch earns for the posts it consumes:
// the sum of each post's share. posts are payload sizes in bytes.
func ExpectedBatchReward(posts []uint64, bps int64, feePerByte uint64) *big.Int {
	total := new(big.Int)
	for _, p := range posts {
		total.Add(total, BatchRewardShare(PostedDataFee(p, feePerByte), bps))
	}
	return total
}

func lp16(b []byte, name string) ([]byte, error) {
	if len(b) > math.MaxUint16 {
		return nil, fmt.Errorf("%s is %d bytes, above 65535", name, len(b))
	}
	out := make([]byte, 2, 2+len(b))
	binary.BigEndian.PutUint16(out, uint16(len(b)))
	return append(out, b...), nil
}

func lp32(b []byte, name string) ([]byte, error) {
	if uint64(len(b)) > math.MaxUint32 {
		return nil, fmt.Errorf("%s is too long", name)
	}
	out := make([]byte, 4, 4+len(b))
	binary.BigEndian.PutUint32(out, uint32(len(b)))
	return append(out, b...), nil
}

func be64(v uint64) []byte {
	out := make([]byte, 8)
	binary.BigEndian.PutUint64(out, v)
	return out
}

// BatchContentHash is SHA-256 over the batch's full content, as the chain
// computes it (every MsgSubmitBatch field but the sequencer and RewardTo).
func BatchContentHash(b MsgSubmitBatch) ([32]byte, error) {
	buf := []byte(batchContentDomain)
	id, err := lp16([]byte(b.RollupID), "rollup id")
	if err != nil {
		return [32]byte{}, err
	}
	buf = append(buf, id...)
	buf = append(buf, be64(b.BatchIndex)...)
	for _, f := range []struct {
		v    []byte
		name string
	}{{b.StateRoot, "state root"}, {b.PrevStateRoot, "prev state root"}} {
		x, err := lp32(f.v, f.name)
		if err != nil {
			return [32]byte{}, err
		}
		buf = append(buf, x...)
	}
	buf = append(buf, be64(b.TxCount)...)
	for _, f := range []struct {
		v    []byte
		name string
	}{
		{b.DataHash, "data hash"}, {b.Proof, "proof"}, {b.WithdrawalsRoot, "withdrawals root"},
		{b.AnchorSignature, "anchor signature"}, {b.ValidatorSetHash, "validator set hash"},
	} {
		x, err := lp32(f.v, f.name)
		if err != nil {
			return [32]byte{}, err
		}
		buf = append(buf, x...)
	}
	buf = append(buf, be64(b.InboxEnd)...)
	return sha256.Sum256(buf), nil
}

// BatchRewardCommitment is the commitment MsgCommitBatchReward carries:
// SHA-256 over the chain id, the batch's id and index, its content hash and
// the committer.
func BatchRewardCommitment(chainID string, b MsgSubmitBatch, committer string) ([32]byte, error) {
	content, err := BatchContentHash(b)
	if err != nil {
		return [32]byte{}, err
	}
	buf := []byte(batchRewardDomain)
	for _, f := range []struct {
		v    string
		name string
	}{{chainID, "chain id"}, {b.RollupID, "rollup id"}} {
		x, err := lp16([]byte(f.v), f.name)
		if err != nil {
			return [32]byte{}, err
		}
		buf = append(buf, x...)
	}
	buf = append(buf, be64(b.BatchIndex)...)
	buf = append(buf, content[:]...)
	c, err := lp16([]byte(committer), "committer")
	if err != nil {
		return [32]byte{}, err
	}
	buf = append(buf, c...)
	return sha256.Sum256(buf), nil
}

// Type URLs of the batch reward messages (chain v3.3.0+).
const (
	TypeURLMsgCommitBatchReward        = rdkTypeURLPrefix + "MsgCommitBatchReward"
	TypeURLMsgClaimBatchReward         = rdkTypeURLPrefix + "MsgClaimBatchReward"
	TypeURLMsgClaimBatchRewardResponse = rdkTypeURLPrefix + "MsgClaimBatchRewardResponse"
)

// MsgCommitBatchReward commits Committer to a based batch before it is
// submitted (chain v3.3.0+), so its reward can be paid to Committer. Build it
// with NewMsgCommitBatchReward.
type MsgCommitBatchReward struct {
	Committer  string
	RollupID   string
	BatchIndex uint64
	Commitment []byte
}

func (MsgCommitBatchReward) TypeURL() string { return TypeURLMsgCommitBatchReward }

func (m MsgCommitBatchReward) Marshal() []byte {
	w := &protoWriter{}
	w.writeString(1, m.Committer)
	w.writeString(2, m.RollupID)
	w.writeUint64(3, m.BatchIndex)
	w.writeBytes(4, m.Commitment)
	return w.bytes()
}

// NewMsgCommitBatchReward commits committer to batch b on chainID. Send it in
// an earlier block than the batch, then submit b with RewardTo = committer.
func NewMsgCommitBatchReward(committer, chainID string, b MsgSubmitBatch) (MsgCommitBatchReward, error) {
	c, err := BatchRewardCommitment(chainID, b, committer)
	if err != nil {
		return MsgCommitBatchReward{}, err
	}
	return MsgCommitBatchReward{Committer: committer, RollupID: b.RollupID, BatchIndex: b.BatchIndex, Commitment: c[:]}, nil
}

// MsgClaimBatchReward claims a finalized based batch's reward for the account
// that committed to it, when the submission did not name it (chain v3.3.0+).
type MsgClaimBatchReward struct {
	Claimer    string
	RollupID   string
	BatchIndex uint64
}

func (MsgClaimBatchReward) TypeURL() string { return TypeURLMsgClaimBatchReward }

func (m MsgClaimBatchReward) Marshal() []byte {
	w := &protoWriter{}
	w.writeString(1, m.Claimer)
	w.writeString(2, m.RollupID)
	w.writeUint64(3, m.BatchIndex)
	return w.bytes()
}

// MsgClaimBatchRewardResponse carries the uqor a claim paid.
type MsgClaimBatchRewardResponse struct {
	Paid uint64
}

func (MsgClaimBatchRewardResponse) TypeURL() string { return TypeURLMsgClaimBatchRewardResponse }

func (m MsgClaimBatchRewardResponse) Marshal() []byte {
	w := &protoWriter{}
	w.writeUint64(1, m.Paid)
	return w.bytes()
}

// Unmarshal decodes the response bytes.
func (m *MsgClaimBatchRewardResponse) Unmarshal(b []byte) error {
	v, err := readSingleUint64(b)
	m.Paid = v
	return err
}
