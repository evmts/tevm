[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / createLightClient

# Function: createLightClient()

> **createLightClient**(`options`): [`LightClient`](../type-aliases/LightClient.md)

Create a read-only viem `PublicClient` over `@evmts/zevm`'s consensus-verifying WebAssembly
light client (`@evmts/zevm` >= 0.2.0). The light client verifies beacon headers from
`consensusRpcUrl` and proves every execution answer from `executionRpcUrl` against them.
Runs in browsers, workers, Bun, Deno and Node.js.

The client is returned at once. Requests and `tevmReady` wait for backend creation and the first
sync when `autoSync` is enabled. `autoSync` defaults to true for endpoint-created clients and
false for injected backends. Initialization failures reject both requests and `tevmReady`.
A failed first sync also rejects subsequent readiness, sync and status checks with the
original error until the client is explicitly closed.
`tevmLightSync` advances the client and `tevmLightStatus` reports slots.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`LightClientOptions`](../type-aliases/LightClientOptions.md) | - |

## Returns

[`LightClient`](../type-aliases/LightClient.md)

## Throws

When `autoSync` is set to a non-boolean value.

## Example

```ts
import { createLightClient } from '@tevm/memory-client'
const client = createLightClient({
  network: 'mainnet',
  consensusRpcUrl: 'https://beacon.example',
  executionRpcUrl: 'https://rpc.example',
})
await client.tevmReady()
console.log(await client.getBlockNumber(), (await client.tevmLightStatus()).finalizedSlot)
await client.tevmClose()
```
