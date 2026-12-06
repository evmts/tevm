---
"@tevm/node": patch
---

Reject `datadir`, `storageEngine`, `cacheMb`, `era1Dir`, and `genesisAllocPath` in runtimes that cannot load the native addon. `createZevmEngine` previously fell back to the in-memory WASM backend there and dropped the disk options without an error.
