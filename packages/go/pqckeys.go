package rdk

import (
	"errors"

	"github.com/cloudflare/circl/sign/mldsa/mldsa87"
	"golang.org/x/crypto/sha3"
)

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

// IsWeakMLDSAPublicKeyV1 reports whether an ML-DSA-87 (or ML-DSA-65) public
// key fails version 1 of the rule (a polynomial with fewer than 64
// coefficients in [64, 959]).
func IsWeakMLDSAPublicKeyV1(pk []byte) bool {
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

// IsWeakMLKEMPublicKeyV1 reports whether an ML-KEM-1024 encapsulation key
// fails version 1 of the rule (a t_hat polynomial with fewer than 64
// coefficients in [208, 3120]).
func IsWeakMLKEMPublicKeyV1(pk []byte) bool {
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

// ---- Version 2 -------------------------------------------------------------
//
// Adds, per polynomial: ML-DSA t1 needs at least 64 of 256 coefficients in
// [64, 447] or [576, 959]; ML-DSA-87 keys must not verify the trivial forgery
// over KeyStructureProbeMessage; ML-KEM-1024 t = NTT^-1(t_hat) needs at least
// 64 coefficients whose centred value exceeds 208 in absolute value.

// KeyStructureProbeMessage is the fixed message the trivial forgery probe is
// tried on (pure ML-DSA, empty context).
var KeyStructureProbeMessage = []byte("qorechain pqc key structure probe v2")

func dsaPolyOutOfBand(p []byte) bool {
	n := 0
	for i := 0; i < 64; i++ {
		b := p[5*i : 5*i+5]
		for _, c := range [4]uint32{
			uint32(b[0]) | uint32(b[1]&0x03)<<8,
			uint32(b[1])>>2 | uint32(b[2]&0x0f)<<6,
			uint32(b[2])>>4 | uint32(b[3]&0x3f)<<4,
			uint32(b[3])>>6 | uint32(b[4])<<2,
		} {
			if (c >= 64 && c <= 447) || (c >= 576 && c <= 959) {
				n++
			}
		}
	}
	return n < MinMiddleCoefficients
}

const mlkemQ = 3329

// mlkemZetas[i] = 17^BitRev7(i) mod q (FIPS 203, Appendix A).
var mlkemZetas = func() [128]uint32 {
	var z [128]uint32
	for i := 0; i < 128; i++ {
		r := 0
		for b := 0; b < 7; b++ {
			if i&(1<<b) != 0 {
				r |= 1 << (6 - b)
			}
		}
		v := uint32(1)
		for e := 0; e < r; e++ {
			v = v * 17 % mlkemQ
		}
		z[i] = v
	}
	return z
}()

// mlkemInvNTT is FIPS 203 Algorithm 10, ending with the factor 128^-1 = 3303.
func mlkemInvNTT(f *[256]uint32) {
	i := 127
	for l := 2; l <= 128; l <<= 1 {
		for start := 0; start < 256; start += 2 * l {
			zeta := mlkemZetas[i]
			i--
			for j := start; j < start+l; j++ {
				t := f[j]
				f[j] = (t + f[j+l]) % mlkemQ
				f[j+l] = zeta * ((f[j+l] + mlkemQ - t) % mlkemQ) % mlkemQ
			}
		}
	}
	for j := range f {
		f[j] = f[j] * 3303 % mlkemQ
	}
}

func kemPolySmallT(p []byte) bool {
	var f [256]uint32
	for i := 0; i < 128; i++ {
		b0, b1, b2 := uint32(p[3*i]), uint32(p[3*i+1]), uint32(p[3*i+2])
		f[2*i] = (b0 | (b1&0x0f)<<8) % mlkemQ
		f[2*i+1] = (b1>>4 | b2<<4) % mlkemQ
	}
	mlkemInvNTT(&f)
	n := 0
	for _, v := range f {
		c := int(v)
		if c > mlkemQ/2 {
			c -= mlkemQ
		}
		if c > 208 || c < -208 {
			n++
		}
	}
	return n < MinMiddleCoefficients
}

func shake256(n int, parts ...[]byte) []byte {
	h := sha3.NewShake256()
	for _, p := range parts {
		_, _ = h.Write(p)
	}
	out := make([]byte, n)
	_, _ = h.Read(out)
	return out
}

// TrivialForgeryMLDSA87 builds the trivial forgery probe signature for an
// ML-DSA-87 public key over msg (pure ML-DSA, empty context):
// c~ = SHAKE256(mu || w1Encode(0)), z = 0, h = 0, 4627 bytes. It never
// verifies for an honestly generated key.
func TrivialForgeryMLDSA87(publicKey, msg []byte) []byte {
	tr := shake256(64, publicKey)
	mu := shake256(64, tr, []byte{0, 0}, msg)
	cTilde := shake256(64, mu, make([]byte, 8*128))
	sig := make([]byte, 64+7*640+83)
	copy(sig, cTilde)
	// z = 0 packs as gamma1 = 2^19 in 20 bits: the group 00 00 08 00 80.
	for i := 64; i < 64+7*640; i += 5 {
		sig[i+2] = 0x08
		sig[i+4] = 0x80
	}
	return sig
}

// TrivialForgeryVerifiesMLDSA87 reports whether the trivial forgery probe
// verifies against an ML-DSA-87 public key.
func TrivialForgeryVerifiesMLDSA87(publicKey []byte) bool {
	if len(publicKey) != MLDSA87PublicKeySize {
		return false
	}
	var pk mldsa87.PublicKey
	if pk.UnmarshalBinary(publicKey) != nil {
		return false
	}
	return mldsa87.Verify(&pk, KeyStructureProbeMessage, nil, TrivialForgeryMLDSA87(publicKey, KeyStructureProbeMessage))
}

// IsWeakMLDSAPublicKey reports whether an ML-DSA-87 (or ML-DSA-65) public key
// has the structure the chain refuses with pqc code 230 (rule version 2, which
// includes version 1). Any other size reads as not weak.
func IsWeakMLDSAPublicKey(pk []byte) bool {
	if IsWeakMLDSAPublicKeyV1(pk) {
		return true
	}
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
		if dsaPolyOutOfBand(pk[32+320*k : 32+320*(k+1)]) {
			return true
		}
	}
	return polys == 8 && TrivialForgeryVerifiesMLDSA87(pk)
}

// IsWeakMLKEMPublicKey reports whether an ML-KEM-1024 encapsulation key has
// the structure the chain refuses with pqc code 230 (rule version 2, which
// includes version 1). Any other size reads as not weak.
func IsWeakMLKEMPublicKey(pk []byte) bool {
	if IsWeakMLKEMPublicKeyV1(pk) {
		return true
	}
	if len(pk) != MLKEM1024PublicKeySize {
		return false
	}
	for k := 0; k < 4; k++ {
		if kemPolySmallT(pk[384*k : 384*(k+1)]) {
			return true
		}
	}
	return false
}

// ErrWeakPQCKey is returned before a key the chain would refuse (pqc 230) is
// registered or sealed to.
var ErrWeakPQCKey = errors.New("the post-quantum key gives no post-quantum protection (its coefficients are not spread like a real key's); the chain refuses it. Generate a new key pair")
