[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmBackend

# Type Alias: ZevmBackend

> **ZevmBackend** = `object`

Minimal pluggable JSON-RPC backend for a ZEVM engine.
Implement this to plug a WASM-based EVM, ZEVM WASM build, or custom JSON-RPC runtime
into TEVM without loading native `@evmts/zevm` Node-API bindings.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="close"></a> `close` | () => `void` \| `Promise`\<`void`\> | Release backend resources (native handle, WASM instance, worker, etc.). |
| <a id="rpc"></a> `rpc` | (`json`) => `string` \| `null` \| `Promise`\<`string` \| `null`\> | Process a raw JSON-RPC 2.0 string (single, batch, or notification) and return the JSON response or null. |
