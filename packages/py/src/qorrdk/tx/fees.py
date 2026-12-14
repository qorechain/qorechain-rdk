"""Transaction fees at the networks' minimum gas price.

Both networks refuse a transaction whose fee is below 0.1 uqor per unit of gas
(code 13, "insufficient fee", before inclusion: nothing is charged). A default
fee here is never below that floor.
"""

from __future__ import annotations

#: The minimum gas price both networks accept.
MIN_GAS_PRICE = "0.1uqor"
#: The gas limit used when a call names none.
DEFAULT_GAS_LIMIT = 200000


def minimum_fee_amount(gas_limit: int) -> int:
    """The smallest fee in uqor the networks accept for ``gas_limit``: ceil(gas x 0.1)."""
    gas = int(gas_limit)
    if gas < 0:
        raise ValueError(f"gas limit {gas} is negative")
    return (gas + 9) // 10


__all__ = ["MIN_GAS_PRICE", "DEFAULT_GAS_LIMIT", "minimum_fee_amount"]
