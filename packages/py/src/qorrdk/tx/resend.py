"""Safe resending after a timeout or a network halt.

A transaction whose broadcast timed out, or whose node stopped answering (for
example while the network halts at an upgrade height), may still be included.
Sending the same deposit or post again at the NEXT sequence would then do it
twice. Resending is safe only while the account's sequence has not moved: a
new transaction signed at the same sequence can never land next to the first
one.

:func:`check_before_resend` answers which case applies:

- ``"included"``: the first transaction is on chain (by its hash); do not resend.
- ``"sequence_used"``: the account's sequence moved past the one the
  transaction was signed at; do not resend, look at the account's history.
- ``"safe_to_resend"``: the sequence has not moved.
- ``"unknown"``: neither the hash nor the sequence is known; do not resend blindly.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional


class BroadcastUncertainError(RuntimeError):
    """A broadcast whose outcome is not known: it timed out, or the node did
    not answer. Carries what :func:`check_before_resend` needs."""

    def __init__(self, *, address: str, tx_hash: Optional[str], signed_sequence: Optional[int], cause: object = None):
        what = f"transaction {tx_hash}" if tx_hash else "the transaction"
        seq = f" (sequence {signed_sequence})" if signed_sequence is not None else ""
        super().__init__(
            f"the outcome of {what}{seq} is not known: it may still be included. Do not send it "
            "again before checking with check_before_resend: a deposit or a post sent twice is "
            f"done twice. Cause: {cause}"
        )
        self.address = address
        self.tx_hash = tx_hash
        self.signed_sequence = signed_sequence


@dataclass
class ResendCheck:
    #: ``"included"``, ``"sequence_used"``, ``"safe_to_resend"`` or ``"unknown"``.
    status: str
    tx_hash: Optional[str] = None
    code: Optional[int] = None
    height: Optional[int] = None
    signed_sequence: Optional[int] = None
    current_sequence: Optional[int] = None


def check_before_resend(
    *,
    find_tx: Callable[[str], Optional[dict]],
    current_sequence: Callable[[str], int],
    address: str,
    tx_hash: Optional[str] = None,
    signed_sequence: Optional[int] = None,
) -> ResendCheck:
    """Decide whether a transaction of unknown outcome may be sent again.

    ``find_tx(hash)`` returns the transaction (with ``code`` and ``height``)
    or ``None`` while the node does not know it; ``current_sequence(address)``
    returns the account's next sequence.
    """
    if tx_hash:
        found = find_tx(tx_hash)
        if found is not None:
            return ResendCheck(
                "included", tx_hash=tx_hash, code=int(found.get("code", 0)), height=int(found.get("height", 0))
            )
    if signed_sequence is None:
        return ResendCheck("unknown")
    current = int(current_sequence(address))
    if current > int(signed_sequence):
        return ResendCheck("sequence_used", signed_sequence=int(signed_sequence), current_sequence=current)
    return ResendCheck("safe_to_resend", signed_sequence=int(signed_sequence))


__all__ = ["BroadcastUncertainError", "ResendCheck", "check_before_resend"]
