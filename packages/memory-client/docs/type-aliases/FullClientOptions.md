[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / FullClientOptions

# Type Alias: FullClientOptions

> **FullClientOptions** = `Omit`\<[`MemoryClientOptions`](MemoryClientOptions.md), `"datadir"` \| `"wasm"`\> & `object`

Options for `createFullClient`: a persistent Nethermind-inspired ZEVM full client
backed by FlatDB, PathTrie, and NativeFlatKv LSM storage (`storageEngine: 'flat_lsm'`).

## Type Declaration

### datadir

> **datadir**: `string`

Persistent directory where ZEVM stores FlatDB state, PathTrie nodes, and blocks.
