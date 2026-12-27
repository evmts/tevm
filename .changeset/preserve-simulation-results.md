---
"@tevm/actions": patch
---

Keep raw simulation results when return data cannot be decoded, report additional EVM halts per call and retain the unfiltered V1 event list in `rawLogs` when filtering native transfer markers. Skip halting ERC-20 slot probes and explain the full-word requirement for balances.
