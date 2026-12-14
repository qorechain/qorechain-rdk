package rdk

import "errors"

// Post-quantum key checks the kit runs before it registers a key or seals to
// one: a key whose public vector is all zeros is not a real key, so it is
// refused here before a fee is paid. Only the exact key sizes are judged; any
// other size is refused by the chain's size check, so it reads as "not weak".

const (
	// MLDSA87PublicKeySize is rho (32) + 8 polynomials x 320 bytes.
	MLDSA87PublicKeySize = 2592
	// MLDSA65PublicKeySize is rho (32) + 6 polynomials x 320 bytes.
	MLDSA65PublicKeySize = 1952
	// MLKEM1024PublicKeySize is 4 x 384 bytes + rho (32).
	MLKEM1024PublicKeySize = 1568
)

func allZeroBytes(b []byte) bool {
	for _, x := range b {
		if x != 0 {
			return false
		}
	}
	return true
}

// IsWeakMLDSAPublicKey reports whether an ML-DSA-87 (or ML-DSA-65) public key
// is not a real key (its public vector t1 is all zeros).
func IsWeakMLDSAPublicKey(pk []byte) bool {
	if len(pk) != MLDSA87PublicKeySize && len(pk) != MLDSA65PublicKeySize {
		return false
	}
	return allZeroBytes(pk[32:])
}

// IsWeakMLKEMPublicKey reports whether an ML-KEM-1024 encapsulation key is not
// a real key (its public vector is all zeros).
func IsWeakMLKEMPublicKey(pk []byte) bool {
	if len(pk) != MLKEM1024PublicKeySize {
		return false
	}
	return allZeroBytes(pk[:4*384])
}

// ErrWeakPQCKey is returned before a key that is not a real key is registered
// or sealed to.
var ErrWeakPQCKey = errors.New("the post-quantum key is all zeros, so it is not a real key; the chain refuses it. Generate a new key pair")
