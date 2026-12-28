[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / createSessionManager

# Function: createSessionManager()

> **createSessionManager**(`options?`): `object`

Creates an isolated Tevm session manager with idle expiration and per-session serialization.

Set `idleTtlMs` (default 30 minutes), `maximumSessions` (default 32) or a custom `now` clock.
Configure fork hosts with `allowedForkHosts` and `allowPrivateForkUrls`.
Expiry timestamps beyond the JavaScript Date range are reported as the last valid ISO date.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | `SessionManagerOptions` | Session limits and fork URL policy. |

## Returns

`object`

A manager whose handles serialize exclusive tool calls and expire after the configured idle lifetime.

### close

> **close**: (`handle`) => `Promise`\<`boolean`\>

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `handle` | `string` |

#### Returns

`Promise`\<`boolean`\>

### closeAll

> **closeAll**: () => `Promise`\<`void`\>

#### Returns

`Promise`\<`void`\>

### createFork

> **createFork**: (`input`) => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | \{ `blockNumber?`: `string`; `chain?`: `"auto"` \| `"mainnet"` \| `"optimism"` \| `"base"`; `url`: `string`; \} |
| `input.blockNumber?` | `string` |
| `input.chain?` | `"auto"` \| `"mainnet"` \| `"optimism"` \| `"base"` |
| `input.url` | `string` |

#### Returns

`Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>

### createLocal

> **createLocal**: () => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>

#### Returns

`Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>

### get

> **get**: (`handle`) => `MemoryClient`

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `handle` | `string` |

#### Returns

`MemoryClient`

### size

> **size**: () => `number`

#### Returns

`number`

### withSession

> **withSession**: \<`T`\>(`handle`, `work`) => `Promise`\<`T`\>

#### Type Parameters

| Type Parameter |
| ------ |
| `T` |

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `handle` | `string` |
| `work` | (`client`) => `Promise`\<`T`\> |

#### Returns

`Promise`\<`T`\>

## Example

```js
import { createSessionManager } from '@tevm/mcp'

const sessions = createSessionManager()
const { handle } = await sessions.createLocal()
const blockNumber = await sessions.withSession(handle, (client) => client.getBlockNumber())
console.log(blockNumber)
```
