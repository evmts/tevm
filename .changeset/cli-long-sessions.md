---
"@tevm/cli": patch
---

Restore named sessions that mined more than 10,000 blocks past their starting block. ZEVM rejects a larger single mine request, so every command on such a session failed with `Invalid params`.
