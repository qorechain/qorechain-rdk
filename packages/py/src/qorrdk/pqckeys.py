"""Post-quantum key checks the kit runs before it registers a key or seals to one.

The chain refuses (pqc code 230) an ML-DSA or ML-KEM public key whose
polynomial coefficients are not spread like a real key's: every polynomial of
the key must have at least 64 of its 256 coefficients in the middle of the
coefficient range. The same rule runs here, so such a key is caught before a
fee is paid, and the kit never encrypts to one. Only the exact key sizes are
judged; a key of any other size is refused by the chain's size check, so it
reads as "not weak" here.
"""

from __future__ import annotations

#: ML-DSA-87 public key size: rho (32) + 8 polynomials x 320 bytes.
ML_DSA_87_PUBLIC_KEY_SIZE = 2592
#: ML-DSA-65 public key size: rho (32) + 6 polynomials x 320 bytes.
ML_DSA_65_PUBLIC_KEY_SIZE = 1952
#: ML-KEM-1024 encapsulation key size: 4 x 384 bytes + rho (32).
ML_KEM_1024_PUBLIC_KEY_SIZE = 1568
#: How many of a polynomial's 256 coefficients must lie in the middle range.
MIN_MIDDLE_COEFFICIENTS = 64


def _dsa_poly_weak(p: bytes) -> bool:
    middle = 0
    for i in range(64):
        b0, b1, b2, b3, b4 = p[5 * i : 5 * i + 5]
        for c in (
            b0 | ((b1 & 0x03) << 8),
            (b1 >> 2) | ((b2 & 0x0F) << 6),
            (b2 >> 4) | ((b3 & 0x3F) << 4),
            (b3 >> 6) | (b4 << 2),
        ):
            if 64 <= c <= 959:
                middle += 1
    return middle < MIN_MIDDLE_COEFFICIENTS


def _kem_poly_weak(p: bytes) -> bool:
    middle = 0
    for i in range(128):
        b0, b1, b2 = p[3 * i : 3 * i + 3]
        for c in (b0 | ((b1 & 0x0F) << 8), (b1 >> 4) | (b2 << 4)):
            if 208 <= c <= 3120:
                middle += 1
    return middle < MIN_MIDDLE_COEFFICIENTS


def is_weak_ml_dsa_public_key(pk: bytes) -> bool:
    """Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the
    chain refuses with pqc code 230. Any other size returns ``False``."""
    pk = bytes(pk)
    if len(pk) == ML_DSA_87_PUBLIC_KEY_SIZE:
        polys = 8
    elif len(pk) == ML_DSA_65_PUBLIC_KEY_SIZE:
        polys = 6
    else:
        return False
    return any(_dsa_poly_weak(pk[32 + 320 * k : 32 + 320 * (k + 1)]) for k in range(polys))


def is_weak_ml_kem_public_key(pk: bytes) -> bool:
    """Whether an ML-KEM-1024 encapsulation key has the structure the chain
    refuses with pqc code 230. Any other size returns ``False``."""
    pk = bytes(pk)
    if len(pk) != ML_KEM_1024_PUBLIC_KEY_SIZE:
        return False
    return any(_kem_poly_weak(pk[384 * k : 384 * (k + 1)]) for k in range(4))


def assert_pqc_key_structure(pk: bytes, kind: str, what: str = "public key") -> None:
    """Raise before a key the chain would refuse is registered or used.
    ``kind`` is ``"ml-dsa"`` or ``"ml-kem"``."""
    weak = is_weak_ml_dsa_public_key(pk) if kind == "ml-dsa" else is_weak_ml_kem_public_key(pk)
    if weak:
        name = "ML-DSA" if kind == "ml-dsa" else "ML-KEM"
        raise ValueError(
            f"the {name} {what} gives no post-quantum protection (its coefficients are not "
            "spread like a real key's); the chain refuses it. Generate a new key pair."
        )


__all__ = [
    "ML_DSA_87_PUBLIC_KEY_SIZE",
    "ML_DSA_65_PUBLIC_KEY_SIZE",
    "ML_KEM_1024_PUBLIC_KEY_SIZE",
    "MIN_MIDDLE_COEFFICIENTS",
    "is_weak_ml_dsa_public_key",
    "is_weak_ml_kem_public_key",
    "assert_pqc_key_structure",
]
