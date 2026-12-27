---
"@tevm/actions": patch
---

Reject malformed return bytes from successful `eth_simulateV1` calls. Omitted and empty return data still resolve to `0x`.
