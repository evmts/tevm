[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / createTevmTransport

# Function: createTevmTransport()

> **createTevmTransport**(`options?`): `Transport`\<`"tevm"`, \{ `tevm`: `ZevmEngine`; \}, `EIP1193RequestFn`\>

Create a viem transport over one isolated ZEVM engine (native or pluggable WASM backend).
Retries are disabled because replaying a mutation after a transport failure can execute it twice.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`MemoryClientOptions`](../type-aliases/MemoryClientOptions.md) | - |

## Returns

`Transport`\<`"tevm"`, \{ `tevm`: `ZevmEngine`; \}, `EIP1193RequestFn`\>

## Throws

When `chainId` conflicts with `common.id`.

## Example

```ts
import { createClient } from 'viem'
import { createTevmTransport } from '@tevm/memory-client'
const client = createClient({ transport: createTevmTransport() })
await client.transport.tevm.ready()
await client.transport.tevm.close()
```
