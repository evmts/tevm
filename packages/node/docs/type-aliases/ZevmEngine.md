[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmEngine

# Type Alias: ZevmEngine

> **ZevmEngine** = `object`

Serialized access to a ZEVM or pluggable WASM JSON-RPC dispatcher.
`request` returns an RPC result or throws a structured error. `rpc` accepts
raw JSON, including batches and notifications, and returns the wire response.
Events: `request`, `response`, `block`, `consoleLog` (when enabled), `error`, `close`. Close releases backend state.
`events` is a zero-dependency emitter, not a `node:events` `EventEmitter`.

## Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="close"></a> `close` | `public` | () => `Promise`\<`void`\> | - |
| <a id="events"></a> `events` | `public` | [`EngineEventEmitter`](EngineEventEmitter.md)\<[`ZevmEngineEvents`](ZevmEngineEvents.md)\> | - |
| <a id="postquantum"></a> `postQuantum` | `readonly` | [`ResolvedPostQuantumConfig`](ResolvedPostQuantumConfig.md) | - |
| <a id="ready"></a> `ready` | `public` | () => `Promise`\<`void`\> | - |
| <a id="request"></a> `request` | `public` | (`request`) => `Promise`\<[`JsonValue`](JsonValue.md)\> | Submit a request with the method and parameters it has at call time. |
| <a id="rpc"></a> `rpc` | `public` | (`json`) => `Promise`\<`string` \| `null`\> | Return the raw wire response, or null for valid notifications. The native backend replies to malformed request objects with an error. |
