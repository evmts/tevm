# @tevm/node

A thin serialized JSON-RPC wrapper around [ZEVM](https://github.com/evmts/zevm) with pluggable native and WASM EVM backend support. By default it delegates execution and node state to `@evmts/zevm`'s `NativeNode` (Voltaire + Guillotine Mini), or accepts any `{ rpc(json), close() }` sync/async `backend` (such as a WASM-based EVM) without loading native bindings or any Node built-in.

```js
import { createZevmEngine } from '@tevm/node'

// Default: native ZEVM Node-API backend
const engine = createZevmEngine()
try {
	console.log(await engine.request({ method: 'eth_chainId' }))
} finally {
	await engine.close()
}

// Pluggable: WASM EVM or custom JSON-RPC backend (never loads @evmts/zevm native addon)
const wasmEngine = createZevmEngine({
	backend: {
		rpc: async (json) => wasmInstance.rpc(json),
		close: () => wasmInstance.free(),
	},
})
```

`rpc` accepts raw JSON including batches and notifications. On the native backend, valid notifications have no reply. A malformed object such as `{}` returns error `-32600` with `id: null`, even when it appears in a batch. `request` throws `NativeRpcError` with the backend code and data, and rejects with a `TypeError` when the request is not an object with a string `method`. Close releases the underlying native or WASM handle. See the [migration guide](https://github.com/evmts/tevm/blob/main/docs/native-engine-migration.md) for configuration and native build requirements.

`request` writes `jsonrpc` and `id` itself. A backend reply must be a JSON-RPC 2.0 response whose `id` matches the request; anything else rejects as a transport fault, not a `NativeRpcError`.

## Options

| Option               | Type                                                                           | Behavior                                                                                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chainId`            | `number`                                                                       | Chain ID of the node. Defaults to `common.id`, then 31337.                                                                                                                                                                                        |
| `common`             | `{ id: number }`                                                               | Chain definition. `chainId` and `common.id` must be equal when both are given; a conflict throws.                                                                                                                                                 |
| `hardfork`           | `'osaka' \| 'amsterdam' \| 'bogota' \| string`                                 | Execution hardfork selector. When omitted, `engine.postQuantum.hardfork` is `'auto'` and ZEVM follows its chain defaults even when post-quantum flags are provided. `'bogota'` (alias `'hegota'`) enables EIP-8141 Frame Transactions by default. |
| `postQuantum`        | `{ enableEip8141?: boolean; enablePqPrecompiles?: boolean }`                   | Post-quantum execution flags for EIP-8141 and opt-in PQ precompiles (`0x0200`–`0x0204`).                                                                                                                                                          |
| `mining`             | `{ auto?: boolean; interval?: number }`                                        | Automine defaults to `true`. `interval` is whole seconds; `0` disables the timer.                                                                                                                                                                 |
| `fork`               | `{ url: string; blockNumber?: number; blockHash?: string; cacheDir?: string }` | Select an upstream height or use a block hash for strict historical replay. Native disk caching with `cacheDir` requires `@evmts/zevm` >= 0.2.0.                                                                                                  |
| `fetch`              | `typeof fetch`                                                                 | `fetch` for the `@evmts/zevm/browser` WASM backend. Ignored by native and injected backends.                                                                                                                                                      |
| `backend`            | `{ rpc(json), close() }`                                                       | Custom JSON-RPC backend that replaces `@evmts/zevm`. Mutually exclusive with `wasm`.                                                                                                                                                              |
| `wasm`               | `boolean \| ArrayBuffer \| ArrayBufferView \| WebAssembly.Module`              | Force `@evmts/zevm/browser`'s compiled WASM backend (`true` or bytes/module), or disable auto-WASM in browsers (`false`).                                                                                                                         |
| `datadir`            | `string`                                                                       | Persistent full-client data directory (native Node-API only; rejected with `wasm`). Requires the full-client engine planned for 0.3.0.                                                                                                            |
| `storageEngine`      | `'flat_lsm' \| 'legacy_disk'`                                                  | Persistent disk storage engine (`ZevmStorageEngine`) for `datadir`.                                                                                                                                                                               |
| `cacheMb`            | `number`                                                                       | Bounded RAM cache budget in MiB for `'flat_lsm'` (safe integer >= 16).                                                                                                                                                                            |
| `historyRetention`   | `number`                                                                       | Number of blocks of reverse historical state retained behind persisted head (unsigned safe integer).                                                                                                                                              |
| `era1Dir`            | `string`                                                                       | Directory of pre-Merge `.era1` archives to import on startup.                                                                                                                                                                                     |
| `genesisAllocPath`   | `string`                                                                       | Path to a custom JSON genesis allocation file.                                                                                                                                                                                                    |
| `allowEngineMethods` | `boolean`                                                                      | Enable Consensus Layer `engine_*` JSON-RPC methods on this node.                                                                                                                                                                                  |
| `consoleLog`         | `boolean \| (message, raw) => void`                                            | Print Solidity `console.log` output (`true` logs via `console.info`). Disabled by default.                                                                                                                                                        |

When TEVM selects the backend, the seven full-client options from `datadir` through `allowEngineMethods` require the native addon. Explicit values such as `historyRetention: 0` and `allowEngineMethods: false` also prevent fallback to WebAssembly.

An injected `backend` owns its chain ID and receives no native configuration from TEVM. When `chainId` or `common` is also given, the engine calls `eth_chainId` during initialization and `ready()` rejects on a mismatch. A backend without `eth_chainId` (`-32601`) is not checked.

### Short in-memory tests

In an isolated test worker, `nativeDispatch: 'sync'` runs each native call on the worker's JavaScript thread. It avoids the native worker-pool round trip. Each engine still queues its requests in order, validates wire responses and returns promises. The default is `'async'` where supported.

```ts
import { createZevmEngine } from '@tevm/node'

const engine = createZevmEngine({ chainId: 31337, hardfork: 'osaka', nativeDispatch: 'sync' })
try {
	await engine.ready()
	console.log(await engine.request({ method: 'eth_blockNumber' }))
} finally {
	await engine.close()
}
```

A long execution blocks other JavaScript in that worker. Use the default for servers, forks, disk storage, slow contracts, and any tests that can reset the chain onto a remote fork. Sync dispatch rejects fork and storage options at construction, injected backends and WASM. It does not inspect later raw RPC payloads for network access.

## Events

`engine.events` is a zero-dependency emitter with `on`, `once`, `off`, `removeListener`, `removeAllListeners`, `emit` and `listenerCount`. It is not a `node:events` `EventEmitter`.

| Event         | Payload                                  | Emitted                                                                           |
| ------------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| `request`     | `{ method, params? }`                    | Before each `request()` dispatch.                                                 |
| `response`    | `{ request, result }`                    | After each successful `request()`.                                                |
| `rpcComplete` | `{ api, outcome, durationMs }`           | Once per public backend dispatch, including failures and raw batches.             |
| `block`       | `eth_getBlockByNumber` result            | Newly observed blocks, subject to the polling limits below.                       |
| `consoleLog`  | `{ message, signature, calldata, args }` | For each decoded Solidity `console.log` call. Requires `consoleLog`.              |
| `error`       | the thrown value                         | When observer work fails. See below.                                              |
| `close`       | none                                     | Once, when the engine closes or initialization fails. Listeners are then removed. |

Listeners are observers. A throwing listener, a throwing `consoleLog` handler, a failed console log drain and a failed block fetch never replace an RPC result and never mask a revert error. The failure is emitted as an `error` event, and dropped when there is no `error` listener. A listener or `consoleLog` handler that returns a rejecting promise is reported the same way and never causes an unhandled rejection. Each `request` and `response` listener receives a separate copy. Mutations stay local to that listener.

A backend response must be JSON-RPC 2.0 with exactly one of `result` and `error`, and `error` must be an object with an integer `code` and a string `message`. Anything else rejects the request as a transport fault instead of a `NativeRpcError`.

The first `block` listener records the current head before queued requests reach the backend. Block events track changes in height. A raw `rpc` batch is polled after the whole batch finishes. If one batch reverts and mines, replacement blocks at or below the previously observed head are missed. Send `evm_revert` and `evm_mine` separately to observe those blocks.

While a `block` listener is subscribed, the engine polls every 50 ms and runs at most one poll at a time. A block that the backend reports as `null` is retried by the next poll. When more than 64 blocks appear between two polls, only the tip block is emitted.

### RPC metrics

Subscribe before dispatch to measure backend latency and count outcomes. This example prints `request success` and the elapsed milliseconds.

```ts
import { createZevmEngine } from '@tevm/node'

const engine = createZevmEngine()
engine.events.on('rpcComplete', ({ api, outcome, durationMs }) => {
	console.info(api, outcome, durationMs)
})
try {
	await engine.request({ method: 'eth_chainId' })
} finally {
	await engine.close()
}
```

Use `api` (`request` or `rpc`) and `outcome` as metric labels. Record `durationMs` as a histogram value. It measures the backend call through settlement, excluding queue wait, block polling, decoding, console draining and listener work. If the host blocks access to its timer, the duration is zero. The frozen event omits method names, IDs, parameters, results, URLs and error details. Other events such as `request`, `response` and `error` may contain sensitive data.

| Outcome            | Meaning                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `success`          | A result, or a batch of results.                                                           |
| `rpc_error`        | A JSON-RPC error, including any error in an otherwise valid batch.                         |
| `backend_error`    | The backend threw or rejected.                                                             |
| `invalid_response` | Typed decoding failed, or a raw reply was malformed, including any malformed batch member. |
| `no_response`      | Raw `rpc()` returned `null`, as expected for notifications.                                |

A raw batch counts once. Subscribing adds one JSON parse of each non-null raw reply to check envelope shape. Raw replies pass through unchanged and their IDs are not matched to requests. Typed `request()` retains its usual ID checks and errors. Internal engine calls and failures before dispatch (including serialization and closed engines) produce no completion. Remove the listener with `off` or close the engine to stop observing.

## Solidity `console.log`

```js
const engine = createZevmEngine({
	// `true` prints with console.info. A function receives each message instead.
	consoleLog: (message, { calldata, args }) => console.log(`[sol] ${message}`),
})
engine.events.on('consoleLog', ({ message, signature, calldata, args }) => {
	// signature: 'log(string,uint256)', args: ['balance: %d', 42n], message: 'balance: 42'
})
engine.events.on('error', (error) => console.error('observer failed', error))
```

The engine drains captured calls with `tevm_drainConsoleLogs` after `eth_call`, `eth_estimateGas`, `eth_sendTransaction`, `eth_sendRawTransaction`, `eth_simulateV1`, `evm_mine`, `anvil_mine` and `hardhat_mine`, through both `request` and `rpc`, and also after a reverted call. Messages follow Node's `util.format`: `%s`, `%d`, `%i`, `%f`, `%o` and `%%`. A backend without `tevm_drainConsoleLogs` produces no messages.

## Browsers and WASM

`@tevm/node` has no static Node built-in import and bundles cleanly with `platform: 'browser'`.

- **Zero-config in browsers and workers**: when `@evmts/zevm` is installed, calling `createZevmEngine()` outside Node.js automatically loads `@evmts/zevm/browser`'s compiled `zevm.wasm` reactor during initialization:

```js
import { createZevmEngine } from '@tevm/node'

// Works with zero configuration in browsers (WASM) and Node.js (native Node-API)
const engine = createZevmEngine({ chainId: 31337 })
try {
	console.log(await engine.request({ method: 'eth_chainId' }))
} finally {
	await engine.close()
}
```

- **Explicit WASM anywhere (Node.js, Bun, Deno, Cloudflare Workers, custom asset URLs)**: pass `wasm` bytes or a compiled `WebAssembly.Module`, or build a backend directly with `createWasmBackend`:

```js
import { createWasmBackend, createZevmEngine } from '@tevm/node'

// Option 1: pass pre-loaded WASM bytes or a WebAssembly.Module directly
const engine = createZevmEngine({ wasm: wasmBytes })

// Option 2: construct the reusable ZevmBackend explicitly
const backend = await createWasmBackend({ chainId: 31337, wasm: wasmBytes })
const customEngine = createZevmEngine({ backend, chainId: 31337 })
```

- **Custom JSON-RPC backend**: pass any `{ rpc(json), close() }` object without loading `@evmts/zevm` at all:

```js
import { createZevmEngine } from '@tevm/node'

const engine = createZevmEngine({
	backend: {
		rpc: (json) => wasmNode.rpc(json), // string | null, sync or async
		close: () => wasmNode.free(),
	},
})
```

`rpc` receives one raw JSON-RPC 2.0 string (single request, batch or notification) and returns the JSON response, or `null` for a notification. The native addon `@evmts/zevm` is an optional dependency, loaded when neither `backend` nor `wasm` is given. Runtimes that can synchronously require the addon use `process.getBuiltinModule('node:module')`. Other Node.js, Bun and Deno runtimes import the addon's ESM entry during `ready()`. Pass `wasm: false` to opt out of automatic WASM loading. When the addon provides `rpcAsync`, the engine uses it so fork requests do not block the event loop.

The Node.js package engine range is `^20.19.0 || >=22.12.0`. The CommonJS builds of `@tevm/node` and `@tevm/memory-client` transitively require the ESM-only `@noble/post-quantum`, so they need Node's synchronous ESM loading support. Both ESM entry points also load on Node 20.11.0. The optional ZEVM 0.1.0 dependency declares its own Node.js minimum of 22.12.0.

`hardfork` and `postQuantum` reach the native addon (as `hardfork`, `enable_eip8141` and `enable_pq_precompiles`) only when you set them. For WASM, `@evmts/zevm/browser` must support explicit `hardfork`, `postQuantum`, and custom `fetch`. WASM factories with the fork capability receive number-only forks in the constructor. Otherwise the wrapper sends one `anvil_reset`.

For strict replay, set `fork.blockHash` to a 32-byte hex string prefixed with `0x`. An optional `fork.blockNumber` must match. The SDK sends `anvil_reset` on a fresh native or Wasm backend and checks `zevm_nodeInfo.fork` before `ready()` resolves. A caller-provided `backend` must already have that pin. The SDK checks it without resetting the backend. A persistent `datadir` cannot be forked.

The upstream must support `eth_getBlockByHash` and EIP-1898 state reads. A ZEVM build with hash-pinning support is required. Older builds that reject or ignore the option fail initialization. Unavailable historical data raises `-32016 ForkBlockUnavailable` without a retry by height.

## Light client

`createLightClientBackend` wraps `@evmts/zevm/browser`'s consensus-verifying WASM light client (`@evmts/zevm` >= 0.2.0). It verifies beacon headers from `consensusRpcUrl` and proves execution answers from `executionRpcUrl` against them. By default it runs the first `sync()` before it resolves; pass `autoSync: false` to skip it.

```js
import { createLightClientBackend, createZevmEngine } from '@tevm/node'

const backend = await createLightClientBackend({
	network: 'mainnet',
	consensusRpcUrl: 'https://beacon.example',
	executionRpcUrl: 'https://rpc.example',
})
const engine = createZevmEngine({ backend })
console.log(await engine.request({ method: 'eth_blockNumber' }), backend.status().finalizedSlot)
await engine.close()
```

## Mainnet hardfork rules

With `chainId: 1`, pending transactions follow the mainnet hardfork schedule.
From Osaka (timestamp 1764798551), a declared transaction gas limit above
16,777,216 is rejected with `NativeRpcError.code === -32000`. This applies to
submission and signing, independently of the block gas limit. Non-validating
simulations retain their simulation gas bound.

The same Osaka activation changes ModExp (`0x05`): each declared operand is
limited to 1,024 bytes and EIP-7883 pricing starts at 500 gas. Calls with
oversized operands or insufficient forwarded gas fail. Earlier pending block
contexts retain Prague behavior. These rules require the companion native addon
built from the matching Voltaire/Guillotine Mini/ZEVM source; the JavaScript
wrapper delegates execution to that addon.
