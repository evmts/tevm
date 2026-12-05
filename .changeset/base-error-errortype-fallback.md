---
"@tevm/errors": patch
---

Fix `BaseError` cause extraction so `Error` causes with an empty `message` and non-empty `errorType` fall back to `errorType` instead of returning an empty detail string.
