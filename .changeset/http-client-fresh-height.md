---
"@tevm/http-client": patch
---

Set `cacheTime: 0` in `createHttpClient`, matching `createMemoryClient`. `getBlockNumber()` previously returned the height from before `tevm.mine()` for up to four seconds.
