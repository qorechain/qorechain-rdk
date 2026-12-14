"""Decode ``rdk`` module events from a transaction result.

The decoders filter a transaction's events down to the ``rdk`` ones and expose
their attributes as a plain map.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

#: The event types emitted by the ``rdk`` module.
RDK_EVENT_TYPES: tuple[str, ...] = (
    "rollup_created",
    "rollup_paused",
    "rollup_resumed",
    "rollup_stopped",
    "batch_submitted",
    "batch_challenged",
    "batch_finalized",
    "batch_rejected",
    "da_blob_stored",
    "da_blob_pruned",
    "profile_suggested",
)


@dataclass
class RawEvent:
    """A minimal Cosmos event shape."""

    type: str
    attributes: Sequence[dict]


@dataclass
class DecodedRdkEvent:
    """A decoded ``rdk`` event with its attributes as a map."""

    type: str
    attributes: dict[str, str]


def _as_raw_event(event) -> RawEvent:
    if isinstance(event, RawEvent):
        return event
    return RawEvent(type=event.get("type", ""), attributes=event.get("attributes", []))


def decode_rdk_events(events: Sequence) -> list[DecodedRdkEvent]:
    """Filter and decode the ``rdk`` events from a list of transaction events."""
    out: list[DecodedRdkEvent] = []
    for event in events:
        ev = _as_raw_event(event)
        if ev.type not in RDK_EVENT_TYPES:
            continue
        attributes: dict[str, str] = {}
        for attr in ev.attributes:
            key = attr.get("key") if isinstance(attr, dict) else attr.key
            value = attr.get("value") if isinstance(attr, dict) else attr.value
            attributes[str(key)] = str(value)
        out.append(DecodedRdkEvent(type=ev.type, attributes=attributes))
    return out


def find_rdk_event(events: Sequence, event_type: str) -> Optional[DecodedRdkEvent]:
    """Return the first decoded ``rdk`` event of a given type, if present."""
    for event in decode_rdk_events(events):
        if event.type == event_type:
            return event
    return None


__all__ = [
    "RDK_EVENT_TYPES",
    "RawEvent",
    "DecodedRdkEvent",
    "decode_rdk_events",
    "find_rdk_event",
]


@dataclass
class RollupCreationBurn:
    """The rollup creation burn, read from a creation transaction's events."""

    #: The uqor burned, as a decimal string without a denom.
    amount_uqor: str
    #: The rollup the burn paid for ("" when the transaction names none).
    rollup_id: str
    #: The message index the burn belongs to ("" when the event has none).
    msg_index: str
    #: Whether the burn event itself named the rollup (newer chains add ``rollup_id``).
    named: bool


def _attrs(ev: RawEvent) -> dict[str, str]:
    out: dict[str, str] = {}
    for attr in ev.attributes:
        key = attr.get("key") if isinstance(attr, dict) else attr.key
        value = attr.get("value") if isinstance(attr, dict) else attr.value
        out[str(key)] = str(value)
    return out


def parse_rollup_creation_burns(events: Sequence) -> list[RollupCreationBurn]:
    """The creation burns in a transaction's events.

    Each ``burn`` event with ``source = rollup_create``. Chains that add
    ``rollup_id`` to the event name the rollup there; on chains that do not,
    the rollup comes from the ``rollup_created`` event with the same
    ``msg_index`` (or the only one, when the events carry no index). The bank
    module's own ``burn`` event (``burner``, no ``source``) is skipped.
    """
    raw = [_as_raw_event(e) for e in events]
    created = [_attrs(e) for e in raw if e.type == "rollup_created"]
    out: list[RollupCreationBurn] = []
    for ev in raw:
        if ev.type != "burn":
            continue
        a = _attrs(ev)
        if a.get("source") != "rollup_create":
            continue
        amount = a.get("amount", "").strip()
        if amount.endswith("uqor"):
            amount = amount[: -len("uqor")]
        msg_index = a.get("msg_index", "")
        rollup_id = a.get("rollup_id", "")
        named = rollup_id != ""
        if not named:
            match = next((c for c in created if msg_index != "" and c.get("msg_index") == msg_index), None)
            if match is None and len(created) == 1:
                match = created[0]
            rollup_id = match.get("rollup_id", "") if match else ""
        out.append(RollupCreationBurn(amount, rollup_id, msg_index, named))
    return out


def find_rollup_creation_burn(events: Sequence, rollup_id: Optional[str] = None) -> Optional[RollupCreationBurn]:
    """The creation burn for ``rollup_id`` (or the first one), if the events hold one."""
    burns = parse_rollup_creation_burns(events)
    if rollup_id is None:
        return burns[0] if burns else None
    return next((b for b in burns if b.rollup_id == rollup_id), None)
