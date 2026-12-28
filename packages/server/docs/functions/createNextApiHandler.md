[**@tevm/server**](../README.md)

***

[@tevm/server](../globals.md) / createNextApiHandler

# Function: createNextApiHandler()

> **createNextApiHandler**(`client`, `options?`): (`req`, `res`) => `Promise`\<`void`\>

Defined in: [adapters/createNextApiHandler.js:20](https://github.com/evmts/tevm/blob/main/packages/server/src/adapters/createNextApiHandler.js#L20)

Creates a Next.js API handler for a Tevm JSON-RPC server.
Disable Next's built-in body parser (`export const config = { api: { bodyParser: false } }`)
to preserve raw JSON-RPC `-32700` parse errors and streaming `maxBodySize` enforcement.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`Client`](../type-aliases/Client.md) | - |
| `options?` | \{ `cors?`: `boolean`; `maxBatchSize?`: `number`; `maxBodySize?`: `number`; `requestTimeout?`: `number`; \} | HTTP handler options. |
| `options.cors?` | `boolean` | - |
| `options.maxBatchSize?` | `number` | - |
| `options.maxBodySize?` | `number` | - |
| `options.requestTimeout?` | `number` | - |

## Returns

(`req`, `res`) => `Promise`\<`void`\>

## Example

```typescript
import { createNextApiHandler } from 'tevm/server'
import { createMemoryClient } from 'tevm'

const tevm = createMemoryClient()
export const config = { api: { bodyParser: false } }
export default createNextApiHandler(tevm)
```
