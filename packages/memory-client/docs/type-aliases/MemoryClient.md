[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / MemoryClient

# Type Alias: MemoryClient

> **MemoryClient** = `Client`\<`Transport`\<`"tevm"`, \{ `tevm`: `ZevmEngine`; \}\>, `Chain` \| `undefined`, `Account` \| `undefined`\> & `PublicActions` & `WalletActions`\<`Chain` \| `undefined`, `Account` \| `undefined`\> & `TestActions` & `ReturnType`\<`ReturnType`\<*typeof* [`tevmViemActions`](../functions/tevmViemActions.md)\>\>

Viem client whose transport delegates all execution to a native ZEVM node.
