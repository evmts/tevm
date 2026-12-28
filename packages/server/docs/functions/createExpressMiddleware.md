[**@tevm/server**](../README.md)

***

[@tevm/server](../globals.md) / createExpressMiddleware

# Function: createExpressMiddleware()

> **createExpressMiddleware**(`client`, `options?`): (`req`, `res`, `next?`) => `Promise`\<`void`\>

Defined in: [adapters/createExpressMiddleware.js:33](https://github.com/evmts/tevm/blob/main/packages/server/src/adapters/createExpressMiddleware.js#L33)

Creates express middleware for a Tevm JSON-RPC server.
Mount without `express.json()` on the RPC route so raw JSON-RPC `-32700` parse errors and
body-size limits are preserved end to end.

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

(`req`, `res`, `next?`) => `Promise`\<`void`\>

## Example

```typescript
import express from 'express'
import { createExpressMiddleware } from 'tevm/server'
import { createMemoryClient } from 'tevm'

const tevm = createMemoryClient()

const app = express()
app.post('/rpc', createExpressMiddleware(tevm))
app.listen(8080, () => console.log('listening on 8080'))
```

After creating an express server it can be interacted with using any JSON-RPC client
including viem, ethers or `@tevm/http-client`:
```typescript
import { createHttpClient } from 'tevm/http-client'

const client = createHttpClient({ url: 'http://localhost:8080/rpc' })
const blockNumber = await client.getBlockNumber()
const chainId = await client.getChainId()
```
