"""Transaction fees at the networks' minimum gas price.

Both networks refuse a transaction whose fee is below 0.1 uqor per unit of gas
(code 13, "insufficient fee", before inclusion: nothing is charged). A default
fee here is never below that floor.
"""

from __future__ import annotations

#: The minimum gas price both networks accept.
MIN_GAS_PRICE = "0.1uqor"
#: The gas limit used when a call names none and the fee cannot be simulated
#: (an offline backend, or a node that gives no estimate).
DEFAULT_GAS_LIMIT = 200000
#: The multiplier applied to a simulated gas estimate when a call names no
#: options: the same 1.4 as the TypeScript kit's ``"auto"`` fee.
AUTO_GAS_MULTIPLIER = 1.4


def auto_gas_limit(simulated_gas: int) -> int:
    """The gas limit for a simulated estimate: ceil(estimate x 1.4)."""
    gas = int(simulated_gas)
    if gas < 0:
        raise ValueError(f"simulated gas {gas} is negative")
    return (gas * 14 + 9) // 10


def minimum_fee_amount(gas_limit: int) -> int:
    """The smallest fee in uqor the networks accept for ``gas_limit``: ceil(gas x 0.1)."""
    gas = int(gas_limit)
    if gas < 0:
        raise ValueError(f"gas limit {gas} is negative")
    return (gas + 9) // 10


__all__ = ["MIN_GAS_PRICE", "DEFAULT_GAS_LIMIT", "AUTO_GAS_MULTIPLIER", "auto_gas_limit", "minimum_fee_amount"]
