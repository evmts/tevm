---
"@tevm/cli": patch
---

Reject `set-code`, `set-nonce` and `action send-raw-transaction` when a direct run omits a required option. They previously wrote or broadcast placeholder values. `call --trace` now reads `TEVM_TRACER`.
