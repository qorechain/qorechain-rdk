package rdk

import (
	"context"
	"fmt"
)

// Safe resending after a timeout or a network halt.
//
// A transaction whose broadcast timed out, or whose node stopped answering
// (for example while the network halts at an upgrade height), may still be
// included. Sending the same deposit or post again at the NEXT sequence would
// then do it twice. Resending is safe only while the account's sequence has
// not moved: a new transaction signed at the same sequence can never land
// next to the first one.

// ResendStatus is the answer of CheckBeforeResend.
type ResendStatus string

const (
	// ResendIncluded: the first transaction is on chain (by its hash); do not resend.
	ResendIncluded ResendStatus = "included"
	// ResendSequenceUsed: the account's sequence moved past the one the
	// transaction was signed at; do not resend, look at the account's history.
	ResendSequenceUsed ResendStatus = "sequence_used"
	// ResendSafe: the sequence has not moved; sending again signs at the same sequence.
	ResendSafe ResendStatus = "safe_to_resend"
	// ResendUnknown: neither the hash nor the sequence is known; do not resend blindly.
	ResendUnknown ResendStatus = "unknown"
)

// ResendCheck is what CheckBeforeResend found.
type ResendCheck struct {
	Status          ResendStatus
	TxHash          string
	Code            uint32
	Height          int64
	SignedSequence  uint64
	CurrentSequence uint64
}

// BroadcastUncertainError is a broadcast whose outcome is not known: it timed
// out, or the node did not answer. It carries what CheckBeforeResend needs.
type BroadcastUncertainError struct {
	Address        string
	TxHash         string
	SignedSequence uint64
	HasSequence    bool
	Cause          error
}

func (e *BroadcastUncertainError) Error() string {
	what := "the transaction"
	if e.TxHash != "" {
		what = "transaction " + e.TxHash
	}
	seq := ""
	if e.HasSequence {
		seq = fmt.Sprintf(" (sequence %d)", e.SignedSequence)
	}
	return fmt.Sprintf("the outcome of %s%s is not known: it may still be included. Do not send it again before checking with CheckBeforeResend: a deposit or a post sent twice is done twice. Cause: %v", what, seq, e.Cause)
}

func (e *BroadcastUncertainError) Unwrap() error { return e.Cause }

// ResendLookup is the reads CheckBeforeResend needs. FindTx returns found =
// false while the node does not know the hash.
type ResendLookup struct {
	FindTx          func(ctx context.Context, hash string) (found bool, code uint32, height int64, err error)
	CurrentSequence func(ctx context.Context, address string) (uint64, error)
}

// CheckBeforeResend decides whether a transaction of unknown outcome may be
// sent again: by its hash first, then by whether the account's sequence moved
// past the one it was signed at. Resend only on ResendSafe.
func CheckBeforeResend(ctx context.Context, l ResendLookup, address, txHash string, signedSequence uint64, hasSequence bool) (ResendCheck, error) {
	if txHash != "" && l.FindTx != nil {
		found, code, height, err := l.FindTx(ctx, txHash)
		if err != nil {
			return ResendCheck{}, err
		}
		if found {
			return ResendCheck{Status: ResendIncluded, TxHash: txHash, Code: code, Height: height}, nil
		}
	}
	if !hasSequence {
		return ResendCheck{Status: ResendUnknown}, nil
	}
	cur, err := l.CurrentSequence(ctx, address)
	if err != nil {
		return ResendCheck{}, err
	}
	if cur > signedSequence {
		return ResendCheck{Status: ResendSequenceUsed, SignedSequence: signedSequence, CurrentSequence: cur}, nil
	}
	return ResendCheck{Status: ResendSafe, SignedSequence: signedSequence}, nil
}
