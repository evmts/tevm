---
"@tevm/common": minor
"@tevm/cli": minor
"tevm": minor
---

Add O(1), collision-safe `chainsById` and `getCommonByChainId(chainId)` helpers to `@tevm/common` (re-exported via `tevm/common`), and update `@tevm/cli` (`tevm serve --chain-id` and `loadViemClient`) to resolve all 700+ chains exported by `@tevm/common` canonically instead of the legacy 17-chain map.
