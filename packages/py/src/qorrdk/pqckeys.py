"""Post-quantum key checks the kit runs before it registers a key or seals to
one: a key whose public vector is all zeros is not a real key, so it is refused
here before a fee is paid, and the kit never encrypts to one.

Only the exact key sizes are judged. A key of any other size is refused by the
chain's size check, so it reads as "not weak" here.
"""

from __future__ import annotations

#: ML-DSA-87 public key size: rho (32) + 8 polynomials x 320 bytes.
ML_DSA_87_PUBLIC_KEY_SIZE = 2592
#: ML-DSA-65 public key size: rho (32) + 6 polynomials x 320 bytes.
ML_DSA_65_PUBLIC_KEY_SIZE = 1952
#: ML-KEM-1024 encapsulation key size: 4 x 384 bytes + rho (32).
ML_KEM_1024_PUBLIC_KEY_SIZE = 1568


def is_weak_ml_dsa_public_key(pk: bytes) -> bool:
    """Whether an ML-DSA-87 (or ML-DSA-65) public key is not a real key (its
    public vector t1 is all zeros). Any other size returns False."""
    if len(pk) not in (ML_DSA_87_PUBLIC_KEY_SIZE, ML_DSA_65_PUBLIC_KEY_SIZE):
        return False
    return not any(pk[32:])


def is_weak_ml_kem_public_key(pk: bytes) -> bool:
    """Whether an ML-KEM-1024 encapsulation key is not a real key (its public
    vector is all zeros). Any other size returns False."""
    if len(pk) != ML_KEM_1024_PUBLIC_KEY_SIZE:
        return False
    return not any(pk[: 4 * 384])


def assert_pqc_key_structure(pk: bytes, kind: str, what: str = "public key") -> None:
    """Raise before a key that is not a real key is registered or used.
    ``kind`` is ``"ml-dsa"`` or ``"ml-kem"``."""
    weak = is_weak_ml_dsa_public_key(pk) if kind == "ml-dsa" else is_weak_ml_kem_public_key(pk)
    if weak:
        name = "ML-DSA" if kind == "ml-dsa" else "ML-KEM"
        raise ValueError(
            f"the {name} {what} is all zeros, so it is not a real key; the chain refuses it. "
            "Generate a new key pair."
        )


__all__ = [
    "ML_DSA_87_PUBLIC_KEY_SIZE",
    "ML_DSA_65_PUBLIC_KEY_SIZE",
    "ML_KEM_1024_PUBLIC_KEY_SIZE",
    "is_weak_ml_dsa_public_key",
    "is_weak_ml_kem_public_key",
    "assert_pqc_key_structure",
]
