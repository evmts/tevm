# @tevm/memory-client

Viem public, wallet, test, and TEVM convenience actions over an isolated native ZEVM engine.

```js
import { createMemoryClient } from '@tevm/memory-client'
const client = createMemoryClient()
try {
	console.log(await client.getBlockNumber())
	await client.tevmMine({ blocks: 2 })
	console.log(await client.getBlockNumber())
} finally {
	await client.tevmClose()
}
```

`createTevmTransport` attaches the engine at `client.transport.tevm`. Account helpers, ABI calls, deployment, mining, dump/load and snapshots operate on native state. See the [migration guide](../../docs/native-engine-migration.md).

When you supply a backend or engine, `client.chain` is undefined unless you also supply `common` or `chainId`. Use `await client.getChainId()` to read the engine’s chain ID.

## Light client

`createLightClient` returns a read-only viem public client over `@evmts/zevm`'s consensus-verifying WASM light client (`@evmts/zevm` >= 0.2.0). `client.chain` defaults to viem's definition of `network`. Requests wait for the initial sync when enabled. `tevmClose` aborts a pending initial sync and releases the backend once. After readiness, it lets queued RPC requests finish before release. A failed initial sync also releases the backend and surfaces the sync error.

```js
import { createLightClient } from '@tevm/memory-client'

const client = createLightClient({
	network: 'mainnet',
	consensusRpcUrl: 'https://beacon.example',
	executionRpcUrl: 'https://rpc.example',
})
await client.tevmReady()
console.log(await client.getBlockNumber(), (await client.tevmLightStatus()).finalizedSlot)
await client.tevmLightSync()
await client.tevmClose()
```

Pass `backend` to reuse a `createLightClientBackend` result or inject a test double.
