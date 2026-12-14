package rdk

import "errors"

// Post-quantum key checks the kit runs before it registers a key or seals to
// one. The chain refuses (pqc code 230) an ML-DSA or ML-KEM public key whose
// polynomial coefficients are not spread like a real key's: every polynomial
// must have at least 64 of its 256 coefficients in the middle of the
// coefficient range. Only the exact key sizes are judged; any other size is
// refused by the chain's size check, so it reads as "not weak" here.

const (
	// MLDSA87PublicKeySize is rho (32) + 8 polynomials x 320 bytes.
	MLDSA87PublicKeySize = 2592
	// MLDSA65PublicKeySize is rho (32) + 6 polynomials x 320 bytes.
	MLDSA65PublicKeySize = 1952
	// MLKEM1024PublicKeySize is 4 x 384 bytes + rho (32).
	MLKEM1024PublicKeySize = 1568
	// MinMiddleCoefficients is how many of a polynomial's 256 coefficients
	// must lie in the middle range.
	MinMiddleCoefficients = 64
)

func dsaPolyWeak(p []byte) bool {
	middle := 0
	for i := 0; i < 64; i++ {
		b := p[5*i : 5*i+5]
		cs := [4]uint32{
			uint32(b[0]) | uint32(b[1]&0x03)<<8,
			uint32(b[1])>>2 | uint32(b[2]&0x0f)<<6,
			uint32(b[2])>>4 | uint32(b[3]&0x3f)<<4,
			uint32(b[3])>>6 | uint32(b[4])<<2,
		}
		for _, c := range cs {
			if c >= 64 && c <= 959 {
				middle++
			}
		}
	}
	return middle < MinMiddleCoefficients
}

func kemPolyWeak(p []byte) bool {
	middle := 0
	for i := 0; i < 128; i++ {
		b0, b1, b2 := uint32(p[3*i]), uint32(p[3*i+1]), uint32(p[3*i+2])
		for _, c := range [2]uint32{b0 | (b1&0x0f)<<8, b1>>4 | b2<<4} {
			if c >= 208 && c <= 3120 {
				middle++
			}
		}
	}
	return middle < MinMiddleCoefficients
}

// IsWeakMLDSAPublicKey reports whether an ML-DSA-87 (or ML-DSA-65) public key
// has the structure the chain refuses with pqc code 230.
func IsWeakMLDSAPublicKey(pk []byte) bool {
	var polys int
	switch len(pk) {
	case MLDSA87PublicKeySize:
		polys = 8
	case MLDSA65PublicKeySize:
		polys = 6
	default:
		return false
	}
	for k := 0; k < polys; k++ {
		if dsaPolyWeak(pk[32+320*k : 32+320*(k+1)]) {
			return true
		}
	}
	return false
}

// IsWeakMLKEMPublicKey reports whether an ML-KEM-1024 encapsulation key has
// the structure the chain refuses with pqc code 230.
func IsWeakMLKEMPublicKey(pk []byte) bool {
	if len(pk) != MLKEM1024PublicKeySize {
		return false
	}
	for k := 0; k < 4; k++ {
		if kemPolyWeak(pk[384*k : 384*(k+1)]) {
			return true
		}
	}
	return false
}

// ErrWeakPQCKey is returned before a key the chain would refuse (pqc 230) is
// registered or sealed to.
var ErrWeakPQCKey = errors.New("the post-quantum key gives no post-quantum protection (its coefficients are not spread like a real key's); the chain refuses it. Generate a new key pair")
