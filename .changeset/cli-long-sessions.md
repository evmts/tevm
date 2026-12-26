---
"@tevm/cli": patch
---

Restore named sessions whose local height is above 10,000 blocks. ZEVM rejects a larger single mine request, so every command on such a session failed with `Invalid params`.
