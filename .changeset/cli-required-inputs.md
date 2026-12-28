---
"@tevm/cli": patch
---

Reject `action send-raw-transaction` when a direct run omits `--serialized-transaction`. It previously broadcast a placeholder transaction.
