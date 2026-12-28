---
"@tevm/memory-client": patch
---

Preserve the original light-client sync failure until explicit closure. Reject conflicting chainId and common.id values when an engine is supplied, matching the behavior of newly created engines.
