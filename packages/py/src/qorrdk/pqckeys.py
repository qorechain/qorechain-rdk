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

import hashlib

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


def is_weak_ml_dsa_public_key_v1(pk: bytes) -> bool:
    """Version 1 of the rule. Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the
    chain refuses with pqc code 230. Any other size returns ``False``."""
    pk = bytes(pk)
    if len(pk) == ML_DSA_87_PUBLIC_KEY_SIZE:
        polys = 8
    elif len(pk) == ML_DSA_65_PUBLIC_KEY_SIZE:
        polys = 6
    else:
        return False
    return any(_dsa_poly_weak(pk[32 + 320 * k : 32 + 320 * (k + 1)]) for k in range(polys))


def is_weak_ml_kem_public_key_v1(pk: bytes) -> bool:
    """Version 1 of the rule. Whether an ML-KEM-1024 encapsulation key has the structure the chain
    refuses with pqc code 230. Any other size returns ``False``."""
    pk = bytes(pk)
    if len(pk) != ML_KEM_1024_PUBLIC_KEY_SIZE:
        return False
    return any(_kem_poly_weak(pk[384 * k : 384 * (k + 1)]) for k in range(4))


# ---- Version 2 ------------------------------------------------------------
#
# Adds, per polynomial: ML-DSA t1 needs at least 64 of 256 coefficients in
# [64, 447] or [576, 959]; ML-DSA-87 keys must not verify the trivial forgery
# over KEY_STRUCTURE_PROBE_MESSAGE; ML-KEM-1024 t = NTT^-1(t_hat) needs at least
# 64 coefficients whose centred value exceeds 208 in absolute value.

#: The fixed message the trivial forgery probe is tried on (pure ML-DSA, empty context).
KEY_STRUCTURE_PROBE_MESSAGE = b"qorechain pqc key structure probe v2"

_MLKEM_Q = 3329


def _bitrev7(i: int) -> int:
    return int(f"{i:07b}"[::-1], 2)


#: zetas[i] = 17^BitRev7(i) mod q (FIPS 203, Appendix A).
_MLKEM_ZETAS = [pow(17, _bitrev7(i), _MLKEM_Q) for i in range(128)]


def _t1_coeffs(p: bytes) -> list[int]:
    out: list[int] = []
    for i in range(64):
        b = p[5 * i : 5 * i + 5]
        out += [
            b[0] | ((b[1] & 0x03) << 8),
            (b[1] >> 2) | ((b[2] & 0x0F) << 6),
            (b[2] >> 4) | ((b[3] & 0x3F) << 4),
            (b[3] >> 6) | (b[4] << 2),
        ]
    return out


def _dsa_poly_out_of_band(p: bytes) -> bool:
    n = sum(1 for v in _t1_coeffs(p) if 64 <= v <= 447 or 576 <= v <= 959)
    return n < MIN_MIDDLE_COEFFICIENTS


def _mlkem_inv_ntt(f: list[int]) -> None:
    """FIPS 203 Algorithm 10 (NTT^-1), ending with the factor 128^-1 = 3303 mod q."""
    i = 127
    length = 2
    while length <= 128:
        for start in range(0, 256, 2 * length):
            zeta = _MLKEM_ZETAS[i]
            i -= 1
            for j in range(start, start + length):
                t = f[j]
                f[j] = (t + f[j + length]) % _MLKEM_Q
                f[j + length] = (zeta * ((f[j + length] - t) % _MLKEM_Q)) % _MLKEM_Q
        length <<= 1
    for j in range(256):
        f[j] = (f[j] * 3303) % _MLKEM_Q


def _kem_poly_small_t(p: bytes) -> bool:
    f: list[int] = []
    for i in range(128):
        b0, b1, b2 = p[3 * i], p[3 * i + 1], p[3 * i + 2]
        f += [(b0 | ((b1 & 0x0F) << 8)) % _MLKEM_Q, ((b1 >> 4) | (b2 << 4)) % _MLKEM_Q]
    _mlkem_inv_ntt(f)
    n = 0
    for v in f:
        c = v - _MLKEM_Q if v > _MLKEM_Q / 2 else v
        if c > 208 or c < -208:
            n += 1
    return n < MIN_MIDDLE_COEFFICIENTS


def _shake(n: int, *parts: bytes) -> bytes:
    h = hashlib.shake_256()
    for p in parts:
        h.update(p)
    return h.digest(n)


def trivial_forgery_ml_dsa_87(public_key: bytes, msg: bytes) -> bytes:
    """The trivial forgery probe signature for an ML-DSA-87 public key over
    ``msg`` (pure ML-DSA, empty context): c~ = SHAKE256(mu || w1Encode(0)),
    z = 0, h = 0, 4627 bytes. It never verifies for an honestly generated key."""
    tr = _shake(64, bytes(public_key))
    mu = _shake(64, tr, b"\x00\x00", msg)
    c_tilde = _shake(64, mu, bytes(8 * 128))
    sig = bytearray(64 + 7 * 640 + 83)
    sig[:64] = c_tilde
    # z = 0 packs as gamma1 = 2^19 in 20 bits: the group 00 00 08 00 80.
    for i in range(64, 64 + 7 * 640, 5):
        sig[i + 2] = 0x08
        sig[i + 4] = 0x80
    return bytes(sig)


def trivial_forgery_verifies_ml_dsa_87(public_key: bytes) -> bool:
    """True when the trivial forgery probe verifies against an ML-DSA-87 public key."""
    if len(public_key) != ML_DSA_87_PUBLIC_KEY_SIZE:
        return False
    from dilithium_py.ml_dsa import ML_DSA_87

    sig = trivial_forgery_ml_dsa_87(public_key, KEY_STRUCTURE_PROBE_MESSAGE)
    try:
        return bool(ML_DSA_87.verify(bytes(public_key), KEY_STRUCTURE_PROBE_MESSAGE, sig))
    except Exception:  # noqa: BLE001 - a malformed key is simply "does not verify"
        return False


def is_weak_ml_dsa_public_key(pk: bytes) -> bool:
    """Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the
    chain refuses with pqc code 230 (rule version 2, which includes version 1).
    Any other size returns False."""
    if is_weak_ml_dsa_public_key_v1(pk):
        return True
    if len(pk) == ML_DSA_87_PUBLIC_KEY_SIZE:
        polys = 8
    elif len(pk) == ML_DSA_65_PUBLIC_KEY_SIZE:
        polys = 6
    else:
        return False
    if any(_dsa_poly_out_of_band(pk[32 + 320 * k : 32 + 320 * (k + 1)]) for k in range(polys)):
        return True
    return polys == 8 and trivial_forgery_verifies_ml_dsa_87(pk)


def is_weak_ml_kem_public_key(pk: bytes) -> bool:
    """Whether an ML-KEM-1024 encapsulation key has the structure the chain
    refuses with pqc code 230 (rule version 2, which includes version 1). Any
    other size returns False."""
    if is_weak_ml_kem_public_key_v1(pk):
        return True
    if len(pk) != ML_KEM_1024_PUBLIC_KEY_SIZE:
        return False
    return any(_kem_poly_small_t(pk[384 * k : 384 * (k + 1)]) for k in range(4))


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
    "is_weak_ml_dsa_public_key_v1",
    "is_weak_ml_kem_public_key_v1",
    "KEY_STRUCTURE_PROBE_MESSAGE",
    "trivial_forgery_ml_dsa_87",
    "trivial_forgery_verifies_ml_dsa_87",
    "assert_pqc_key_structure",
]
