---
"@tevm/actions": patch
"@tevm/memory-client": patch
---

`tevmContract` with `addToBlockchain` returns the output of the mined transaction in `rawData` and `data`. A function that returns `false` in a successful transaction no longer looks like one with no result. Reading it adds one `debug_traceTransaction` request. `data` stays absent when the backend cannot trace the transaction.
