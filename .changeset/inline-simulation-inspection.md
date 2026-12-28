---
"@tevm/actions": patch
"tevm": patch
---

Keep state diffs and call traces tied to the simulated execution. Older engines return null for unavailable inspection. Request `trace: 'replay'` to see independent diagnostics in `calls[i].inspection`. Expose peak gas separately when the engine reports it.
