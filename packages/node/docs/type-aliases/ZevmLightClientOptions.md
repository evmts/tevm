[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmLightClientOptions

# Type Alias: ZevmLightClientOptions

> **ZevmLightClientOptions** = `object`

Options for `@evmts/zevm`'s consensus-verifying WebAssembly light client.
Requires `@evmts/zevm` >= 0.2.0.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="autosync"></a> `autoSync?` | `boolean` | Run `sync()` before the backend is returned. Defaults to `true`. |
| <a id="checkpoint"></a> `checkpoint?` | `` `0x${string}` `` | Trusted 32-byte beacon block root to sync from. Defaults to a persisted or built-in checkpoint. |
| <a id="consensusrpcurl"></a> `consensusRpcUrl` | `string` \| readonly `string`[] | Beacon API endpoint: a URL, a comma-separated list, or an ordered array of up to eight URLs. |
| <a id="executionrpcurl"></a> `executionRpcUrl` | `string` \| readonly `string`[] | Execution JSON-RPC endpoint: a URL, a comma-separated list, or an ordered array of up to eight URLs. |
| <a id="fetch"></a> `fetch?` | *typeof* `globalThis.fetch` | `fetch` implementation for `zevm-light.wasm` and every upstream request. Defaults to `globalThis.fetch`. |
| <a id="network"></a> `network?` | [`ZevmLightNetwork`](ZevmLightNetwork.md) | Consensus network to verify. Defaults to `'mainnet'`. |
| <a id="wasm"></a> `wasm?` | [`ZevmWasmSource`](ZevmWasmSource.md) | Pre-loaded `zevm-light.wasm` (or `zevm.wasm`) bytes or module. Defaults to `zevm-light.wasm` next to `@evmts/zevm/browser`. |
