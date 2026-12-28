[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmEngineOptions

# Type Alias: ZevmEngineOptions

> **ZevmEngineOptions** = `object`

Engine configuration. Each engine owns independent state.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="allowenginemethods"></a> `allowEngineMethods?` | `boolean` | Enable Consensus Layer `engine_*` JSON-RPC methods on this node. |
| <a id="backend"></a> `backend?` | [`ZevmBackend`](ZevmBackend.md) | Optional pluggable JSON-RPC backend (such as a custom WASM EVM or worker bridge). Mutually exclusive with `wasm`. When both `backend` and `wasm` are omitted, Node.js, Bun and Deno load `@evmts/zevm`'s native Node-API addon and browsers/edge hosts automatically load `@evmts/zevm/browser`'s compiled WebAssembly reactor. |
| <a id="cachemb"></a> `cacheMb?` | `number` | Bounded RAM cache budget in MiB for `'flat_lsm'` (minimum 16). |
| <a id="chainid"></a> `chainId?` | `number` | Unsigned safe integer chain ID. Defaults to `common.id`, then 31337. With an injected `backend`, initialization fails when the backend's `eth_chainId` differs. |
| <a id="common"></a> `common?` | `object` | Chain definition whose `id` supplies the chain ID. A `chainId` that differs from `common.id` throws. |
| `common.id` | `number` | - |
| <a id="consolelog"></a> `consoleLog?` | `boolean` \| [`ConsoleLogHandler`](ConsoleLogHandler.md) | Print Hardhat `console.log` output from Solidity. `true` writes each message with `console.info`; a function receives each message instead. Messages are drained after `eth_call`, `eth_estimateGas`, `eth_sendTransaction`, `eth_sendRawTransaction`, `eth_simulateV1`, `evm_mine`, `anvil_mine` and `hardhat_mine`, including failed calls. Messages are also emitted as `consoleLog` events. Disabled by default. A backend without `tevm_drainConsoleLogs` produces no messages. A drain failure or a throwing handler is emitted as an `error` event and never changes the RPC result. |
| <a id="datadir"></a> `datadir?` | `string` | Persistent full-client data directory (native Node-API only; rejected by WASM). Pair with `storageEngine: 'flat_lsm'` for Nethermind-style FlatDB + PathTrie + NativeFlatKv LSM storage. |
| <a id="era1dir"></a> `era1Dir?` | `string` | Optional directory of pre-Merge `.era1` archives to import on startup. |
| <a id="fetch"></a> `fetch?` | *typeof* `globalThis.fetch` | `fetch` implementation forwarded to the `@evmts/zevm/browser` WASM backend for loading `zevm.wasm` and for upstream requests. Ignored by the native and injected backends. |
| <a id="fork"></a> `fork?` | `object` | Fork upstream state into a local chain at height zero. Pin `blockNumber` for stable reads. Native on-disk fork caching with `cacheDir` requires `@evmts/zevm` >= 0.2.0. |
| `fork.blockNumber?` | `number` | - |
| `fork.cacheDir?` | `string` | - |
| `fork.url` | `string` | - |
| <a id="genesisallocpath"></a> `genesisAllocPath?` | `string` | Optional custom genesis allocation JSON path. |
| <a id="hardfork"></a> `hardfork?` | `"osaka"` \| `"amsterdam"` \| `"bogota"` \| `string` & `object` | Optional execution hardfork selector (e.g. `'osaka'`, `'amsterdam'`, `'bogota'`). Selecting `'bogota'` (alias `'hegota'`) enables EIP-8141 Frame Transaction rules by default. Omit to follow the backend's chain defaults and activation schedule, even when post-quantum flags are supplied. |
| <a id="historyretention"></a> `historyRetention?` | `number` | Number of blocks of reverse historical state retained behind persisted head. |
| <a id="mining"></a> `mining?` | `object` | Automine defaults to true. Interval is whole seconds; zero disables the timer. |
| `mining.auto?` | `boolean` | - |
| `mining.interval?` | `number` | - |
| <a id="postquantum"></a> `postQuantum?` | `object` | Optional post-quantum execution configuration for EIP-8141 Frame Transactions and opt-in PQ precompiles (`0x0200`–`0x0204`). |
| `postQuantum.enableEip8141?` | `boolean` | - |
| `postQuantum.enablePqPrecompiles?` | `boolean` | - |
| <a id="storageengine"></a> `storageEngine?` | [`ZevmStorageEngine`](ZevmStorageEngine.md) | Disk storage engine for `datadir` (`'flat_lsm'` or `'legacy_disk'`). |
| <a id="wasm"></a> `wasm?` | `boolean` \| [`ZevmWasmSource`](ZevmWasmSource.md) | Control `@evmts/zevm`'s built-in WebAssembly backend. - `true`: force the `@evmts/zevm/browser` WASM reactor (auto-fetching `./zevm.wasm` in browsers/workers). - `ArrayBuffer \| ArrayBufferView \| WebAssembly.Module`: force the WASM reactor using the provided bytes or module (works in browsers, workers, Deno, Bun, and Node.js). - `false`: disable automatic WASM fallback outside Node.js (requires native addon or explicit `backend`). Mutually exclusive with `backend`. |
