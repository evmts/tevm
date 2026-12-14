---
"@tevm/actions": patch
"@tevm/mcp": patch
---

Read simulation output and revert bytes by mined transaction hash. Missing output is explicitly `null`. Snapshot simulations mark preflight failures and continue after mined reverts.
