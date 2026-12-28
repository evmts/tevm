[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / createFullClient

# Function: createFullClient()

> **createFullClient**(`options`): [`MemoryClient`](../type-aliases/MemoryClient.md)

Create a viem client backed by a persistent ZEVM `flat_lsm` full client node
(FlatDB + PathTrie + NativeFlatKv LSM storage) with Engine API enabled by default.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`FullClientOptions`](../type-aliases/FullClientOptions.md) | - |

## Returns

[`MemoryClient`](../type-aliases/MemoryClient.md)

## Example

```ts
import { createFullClient } from '@tevm/memory-client'
const client = createFullClient({ datadir: './.zevm-data', cacheMb: 512 })
console.log(await client.getBlockNumber())
await client.tevmClose()
```
