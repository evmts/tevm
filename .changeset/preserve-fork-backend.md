---
"@tevm/node": patch
---

Keep inherited and non-enumerable backends when capturing a fork. Hash-pinned forks check the caller's backend without resetting it or reading unrelated option getters.
