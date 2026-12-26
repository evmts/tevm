---
"@tevm/actions": patch
---

Return the simulation when a successful call returns no data although its ABI declares outputs, such as `transfer` on a token without a return value. `tevmSimulate` threw a decoding error and lost every result. `result` is now absent for that call. Malformed return bytes on a successful `eth_simulateV1` call now reject the simulation instead of appearing empty.
