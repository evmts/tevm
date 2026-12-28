[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmWasmOptions

# Type Alias: ZevmWasmOptions

> **ZevmWasmOptions** = `object`

Options for instantiating `@evmts/zevm`'s compiled WebAssembly backend.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="chainid"></a> `chainId?` | `number` | Positive unsigned safe integer chain ID. Defaults to `31337`. |
| <a id="fetch"></a> `fetch?` | *typeof* `globalThis.fetch` | `fetch` implementation for loading `zevm.wasm` and for upstream fork requests. Forwarded to `@evmts/zevm/browser`. Requires its custom fetch capability. |
| <a id="fork"></a> `fork?` | [`ZevmEngineOptions`](ZevmEngineOptions.md)\[`"fork"`\] | Fork upstream state in the constructor when supported, or through `anvil_reset` otherwise. |
| <a id="hardfork"></a> `hardfork?` | [`ZevmEngineOptions`](ZevmEngineOptions.md)\[`"hardfork"`\] | Execution hardfork. Requires the WASM backend's hardfork capability. |
| <a id="postquantum"></a> `postQuantum?` | [`ZevmEngineOptions`](ZevmEngineOptions.md)\[`"postQuantum"`\] | Post-quantum execution options. Requires the WASM backend's post-quantum capability. |
| <a id="wasm"></a> `wasm?` | [`ZevmWasmSource`](ZevmWasmSource.md) | Optional pre-loaded `zevm.wasm` binary (`ArrayBuffer`, `TypedArray`, or compiled `WebAssembly.Module`). When omitted in a browser or worker, `@evmts/zevm/browser` fetches `./zevm.wasm` relative to its module URL. |
