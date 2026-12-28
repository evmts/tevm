---
"@tevm/actions": patch
---

Reject malformed return data from successful `eth_simulateV1` calls, including `null`. Omitted and empty return data still resolve to `0x`.
