[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / tevmSimulate

# Function: tevmSimulate()

> **tevmSimulate**(`client`, `params`): `Promise`\<[`SimulateResult`](../type-aliases/SimulateResult.md)\>

Simulate ordered calls and report results, reverts, and transfers.
Successful calls preserve their raw return data even when the ABI cannot decode it.
V1 supports single-call traces. Snapshot fallback requires exclusive node access.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) | - |
| `params` | [`SimulateParams`](../type-aliases/SimulateParams.md) | - |

## Returns

`Promise`\<[`SimulateResult`](../type-aliases/SimulateResult.md)\>

## Example

```ts
import { tevmSimulate } from '@tevm/actions'
import { createZevmEngine } from '@tevm/node'

const client = createZevmEngine()
try {
  const result = await tevmSimulate(client, {
    calls: [{ to: '0x0000000000000000000000000000000000000123', value: 1n }],
  })
  if (!result.success) throw new Error('Simulation failed')
} finally {
  await client.close()
}
```

## Throws

If execution or cleanup fails, or the block is unsupported.
