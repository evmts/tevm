[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / createZevmEngine

# Function: createZevmEngine()

> **createZevmEngine**(`options?`): [`ZevmEngine`](../type-aliases/ZevmEngine.md)

Create an isolated ZEVM engine with serialized JSON-RPC and events.
Uses a caller-supplied pluggable `backend` (such as a WASM EVM adapter) when
provided, and defaults to `@evmts/zevm`'s `NativeNode` otherwise. The native
addon is loaded only when no `backend` is given, so this module bundles for browsers.
Event listeners and the `consoleLog` handler are observers: their errors and async rejections
are delivered to `error` listeners and never change an RPC result. `request` and `response`
listeners receive copies of the payload, so mutating one changes neither the dispatched
request nor the caller's result.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`ZevmEngineOptions`](../type-aliases/ZevmEngineOptions.md) | - |

## Returns

[`ZevmEngine`](../type-aliases/ZevmEngine.md)

## Throws

If configuration is invalid or the default native addon is unavailable.

## Examples

```ts
import { createZevmEngine } from '@tevm/node'
const engine = createZevmEngine({ chainId: 31337 })
console.log(await engine.request({ method: 'eth_blockNumber' }))
await engine.close()
```

```ts
import { createZevmEngine } from '@tevm/node'
// Print Solidity `console.log` output after eth_call and transaction requests.
const engine = createZevmEngine({ consoleLog: (message) => console.log(`[sol] ${message}`) })
engine.events.on('consoleLog', ({ signature, args }) => console.log(signature, args))
await engine.close()
```

```ts
import { createZevmEngine } from '@tevm/node'
// Browser or WASM host: inject the backend. No Node built-in or native addon is loaded.
const engine = createZevmEngine({ backend: { rpc: (json) => wasm.rpc(json), close: () => wasm.free() } })
await engine.close()
```
