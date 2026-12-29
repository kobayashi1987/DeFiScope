"""Check compiled event field names and indexing, which event selectors omit."""

import json
import sys

actor = ("actor", "address", True)
liquidity = [
    actor,
    ("amountA", "uint256", False),
    ("amountB", "uint256", False),
    ("shares", "uint256", False),
]
expected = {
    "Swap": [
        actor,
        ("tokenIn", "address", True),
        ("amountIn", "uint256", False),
        ("amountOut", "uint256", False),
    ],
    "LiquidityAdded": liquidity,
    "LiquidityRemoved": liquidity,
}

abi = json.load(sys.stdin)
for name, fields in expected.items():
    events = [e for e in abi if e["type"] == "event" and e["name"] == name]
    if len(events) != 1 or events[0]["anonymous"]:
        sys.exit(f"Expected exactly one non-anonymous {name} event")
    actual = [(i["name"], i["type"], i["indexed"]) for i in events[0]["inputs"]]
    if actual != fields:
        sys.exit(f"{name} expected {fields}, got {actual}")
print("All three AMMPool economic events match the playbook.")
