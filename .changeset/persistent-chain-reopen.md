---
"@tevm/memory-client": patch
"@tevm/node": patch
---

Keep a persistent chain intact when `createFullClient` reopens its `datadir`.

- A process that is killed no longer loses the blocks, receipts and state it mined. With the default `flat_lsm` storage it previously reopened at the last flushed block, usually genesis.
- State set through dev methods such as `setBalance`, `setCode` and `setStorageAt` survives a reopen.
- `debug_traceTransaction` works for transactions that ran on such state.

The `datadir` option needs `@evmts/zevm` 0.3.0 or later. The error for an older addon and the documentation previously named 0.2.0.
