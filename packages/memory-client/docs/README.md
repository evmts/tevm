**@tevm/memory-client**

***

# @tevm/memory-client

Viem public, wallet, test, and TEVM convenience actions over an isolated native ZEVM engine.

## Mine two blocks

Follow the [workspace setup](https://github.com/evmts/tevm/blob/main/CONTRIBUTING.md#quick-start) to prepare
the native ZEVM addon. From a consuming package in the TEVM workspace,
install the local client and its viem peer, then build the JavaScript entry points.

For a disposable example, use a fresh directory under `packages/` in a
scratch checkout. Run `pnpm init` there first so the workspace recognizes
it as a package. The following commands update its manifest and the
workspace lockfile.

```sh
pnpm add '@tevm/memory-client@workspace:^' 'viem@^2.58.10'
pnpm --filter '@tevm/memory-client...' build:dist
```

Run this ES module with Node.js. A fresh client starts at block `0n` and
reaches `2n` after mining. No separate RPC server is needed.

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

`createTevmTransport` attaches the engine at `client.transport.tevm`. Account helpers, ABI calls, deployment, `tevmSimulate`, ETH & ERC-20 `tevmDeal`, mining, dump/load, and snapshots operate on native state. See the [migration guide](https://github.com/evmts/tevm/blob/main/docs/native-engine-migration.md).

When you supply a backend or engine, `client.chain` is undefined unless you also supply `common` or `chainId`. Use `await client.getChainId()` to read the engine’s chain ID. If you specify both `common` and `chainId`, the IDs must match. This also applies to a supplied engine, which retains its own configuration.

## Full client (`flat_lsm`)

`createFullClient` returns a `MemoryClient` backed by a persistent native ZEVM full client (`@evmts/zevm` >= 0.3.0) with `storageEngine: 'flat_lsm'` (FlatDB + PathTrie + NativeFlatKv LSM) and `allowEngineMethods: true` enabled by default. Passing an empty or missing `datadir` throws a `TypeError`; disk storage options cannot be combined with `wasm`.

```js
import { createFullClient } from '@tevm/memory-client'

const client = createFullClient({
	datadir: './.zevm-data',
	cacheMb: 512,
	historyRetention: 128,
})
try {
	await client.tevmReady()
	console.log(await client.getBlockNumber())
} finally {
	await client.tevmClose()
}
```

## Light client

`createLightClient` returns a read-only viem public client over `@evmts/zevm`'s consensus-verifying WASM light client (`@evmts/zevm` >= 0.2.0). `client.chain` defaults to viem's definition of `network`. Requests wait for the initial sync when enabled. `tevmClose` aborts a pending initial sync and releases the backend once. After readiness, it lets queued RPC requests finish before release. A failed initial sync releases the backend once. Requests, `tevmReady`, `tevmLightSync` and `tevmLightStatus` continue to report that sync error until you explicitly close the client.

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
