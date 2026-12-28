[**@tevm/server**](../README.md)

***

[@tevm/server](../globals.md) / createIpcServer

# Function: createIpcServer()

> **createIpcServer**(`client`, `options?`, `limits?`): `Server`

Defined in: [createIpcServer.js:45](https://github.com/evmts/tevm/blob/main/packages/server/src/createIpcServer.js#L45)

Create an IPC server supporting native RPC and connection-scoped subscriptions.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`Client`](../type-aliases/Client.md) | - |
| `options?` | `ServerOpts` | By default, when the client finishes writing, the server sends all queued replies before closing. Set `allowHalfOpen` to `false` to close immediately when the client finishes writing. |
| `limits?` | \{ `maxBatchSize?`: `number`; `maxMessageSize?`: `number`; `maxSubscriptions?`: `number`; \} | `maxSubscriptions` caps live `eth_subscribe` subscriptions per connection (default 256, or `Infinity` for no cap). |
| `limits.maxBatchSize?` | `number` | - |
| `limits.maxMessageSize?` | `number` | - |
| `limits.maxSubscriptions?` | `number` | - |

## Returns

`Server`

## Throws

If any numeric limit option is invalid.
