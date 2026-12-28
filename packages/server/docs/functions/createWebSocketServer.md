[**@tevm/server**](../README.md)

***

[@tevm/server](../globals.md) / createWebSocketServer

# Function: createWebSocketServer()

> **createWebSocketServer**(`client`, `server`, `options?`): `WebSocketServer`

Defined in: [createWebSocketServer.js:20](https://github.com/evmts/tevm/blob/main/packages/server/src/createWebSocketServer.js#L20)

Attach native JSON-RPC and subscriptions to an HTTP server.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`Client`](../type-aliases/Client.md) | - |
| `server` | `Server`\<*typeof* `IncomingMessage`, *typeof* `ServerResponse`\> | - |
| `options?` | \{ `maxBatchSize?`: `number`; `maxPayload?`: `number`; `maxSubscriptions?`: `number`; `path?`: `string`; \} | `maxSubscriptions` caps live `eth_subscribe` subscriptions per connection (default 256, or `Infinity` for no cap). |
| `options.maxBatchSize?` | `number` | - |
| `options.maxPayload?` | `number` | - |
| `options.maxSubscriptions?` | `number` | - |
| `options.path?` | `string` | - |

## Returns

`WebSocketServer`

## Throws

If any numeric limit option is invalid.
