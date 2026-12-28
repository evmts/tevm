[**@tevm/http-client**](../README.md)

***

[@tevm/http-client](../globals.md) / createHttpClient

# Function: createHttpClient()

> **createHttpClient**(`options`): `object` & `object`

Defined in: [packages/http-client/src/createHttpClient.js:17](https://github.com/evmts/tevm/blob/main/packages/http-client/src/createHttpClient.js#L17)

Create a remote client for a native TEVM HTTP JSON-RPC server.
Block number reads default to a fresh request so they reflect completed mining and state changes.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `name?`: `string`; `url`: `string`; \} | HTTP endpoint URL and optional client name (defaults to `TEVM HTTP`). |
| `options.name?` | `string` | - |
| `options.url` | `string` | - |

## Returns

`object` & `object`

A viem public client extended with TEVM RPC helpers.

## Example

```typescript
import { createHttpClient } from '@tevm/http-client'

const client = createHttpClient({ url: 'http://127.0.0.1:8545' })
const blockNumber = await client.getBlockNumber()
```
