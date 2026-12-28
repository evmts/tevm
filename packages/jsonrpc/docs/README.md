**@tevm/jsonrpc**

***

# @tevm/jsonrpc

Lightweight JSON-RPC 2.0 request/response types and client adapter utilities for Tevm.

## Installation

```bash
pnpm add @tevm/jsonrpc viem
```

## Usage

```ts
import { createJsonRpcFetcher } from '@tevm/jsonrpc'
import { createPublicClient, custom } from 'viem'

const client = createPublicClient({ transport: custom({ request: async () => '0x7a69' }) })
const fetcher = createJsonRpcFetcher(client)
const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_chainId', params: [], id: 1 })
console.log(response) // { jsonrpc: '2.0', method: 'eth_chainId', result: '0x7a69', id: 1 }
```

The adapter preserves the provider’s error code, message and optional `data` through viem’s HTTP and `custom()` transports. For example, a contract revert with code `3` keeps its original revert bytes in `response.error?.data`. Bigints in diagnostics become decimal strings. The adapter omits diagnostic data that cannot be serialized.

If a provider resolves `undefined`, the adapter returns `result: null` so the success envelope survives JSON serialization.

## Documentation

Visit [tevm.sh](https://tevm.sh/) for full documentation.

## License

[MIT](_media/LICENSE)
