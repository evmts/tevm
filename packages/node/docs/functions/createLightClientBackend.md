[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / createLightClientBackend

# Function: createLightClientBackend()

> **createLightClientBackend**(`options`): `Promise`\<[`ZevmLightBackend`](../type-aliases/ZevmLightBackend.md)\>

Create a [ZevmLightBackend](../type-aliases/ZevmLightBackend.md) over `@evmts/zevm`'s
consensus-verifying WebAssembly light client. The client verifies beacon headers from
`consensusRpcUrl` and proves every execution answer from `executionRpcUrl` against them, so neither
upstream is trusted. Runs in browsers, workers, Bun, Deno and Node.js with no Node built-ins.

With `autoSync` (the default) the backend is returned after the first `sync()`, so it can answer
requests at once. With `autoSync: false`, the factory returns as soon as WASM initialization completes.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`ZevmLightClientOptions`](../type-aliases/ZevmLightClientOptions.md) | - |

## Returns

`Promise`\<[`ZevmLightBackend`](../type-aliases/ZevmLightBackend.md)\>

## Throws

When options are invalid (also raised by `@evmts/zevm/browser` for bad endpoints,
checkpoints, networks or `fetch`).

## Throws

When `@evmts/zevm` is missing or older than 0.2.0, or WASM loading or the first sync fails.
The light client is closed before a failed first sync rejects.

## Example

```ts
import { createLightClientBackend, createZevmEngine } from '@tevm/node'
const backend = await createLightClientBackend({
  network: 'mainnet',
  consensusRpcUrl: 'https://beacon.example',
  executionRpcUrl: 'https://rpc.example',
})
const engine = createZevmEngine({ backend })
console.log(await engine.request({ method: 'eth_blockNumber' }), backend.status().finalizedSlot)
await engine.close()
```
