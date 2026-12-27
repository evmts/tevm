[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / LightClient

# Type Alias: LightClient

> **LightClient** = `Client`\<`Transport`\<`"tevm"`, \{ `tevm`: `ZevmEngine`; \}\>, `Chain` \| `undefined`\> & `PublicActions`\<`Transport`\<`"tevm"`, \{ `tevm`: `ZevmEngine`; \}\>, `Chain` \| `undefined`\> & [`LightClientActions`](LightClientActions.md)

Read-only viem client over `@evmts/zevm`'s consensus-verifying WASM light client or an injected
light backend. The selected backend is responsible for proving execution results.
