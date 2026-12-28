[**@tevm/jsonrpc**](../README.md)

***

[@tevm/jsonrpc](../globals.md) / createJsonRpcFetcher

# ~~Function: createJsonRpcFetcher()~~

> **createJsonRpcFetcher**(`client`): [`JsonRpcClient`](../type-aliases/JsonRpcClient.md)

Adapts a viem client to return JSON-RPC envelopes. A missing result becomes `null`.
Provider errors retain their code, message and optional data across HTTP and custom transports.
Diagnostic bigints use decimal strings. The adapter omits data it cannot serialize.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | \{ `request`: `EIP1193RequestFn`\<`undefined`, `false`\>; \} | - |
| `client.request` | `EIP1193RequestFn`\<`undefined`, `false`\> | - |

## Returns

[`JsonRpcClient`](../type-aliases/JsonRpcClient.md)

Client returning the full JSON-RPC response

## Deprecated

Use a native JSON-RPC client for new integrations.

## See

https://ethereum.org/en/developers/docs/apis/json-rpc/

## Example

```typescript
import { createJsonRpcFetcher } from '@tevm/jsonrpc'
import { createPublicClient, custom } from 'viem'

const client = createPublicClient({ transport: custom({ request: async () => '0x0' }) })
const fetcher = createJsonRpcFetcher(client)
const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_blockNumber', params: [], id: 1 })
```
