# TEVM

TEVM is a TypeScript/JavaScript Ethereum execution node and developer toolkit for Node.js, Bun, Deno, and browsers. It wraps **[ZEVM](https://zevm.sh)** (`@evmts/zevm`, combining **Voltaire** primitives/state with **Guillotine Mini** bytecode execution) and pluggable WebAssembly backends, exposing them through viem-compatible clients (`createMemoryClient`, `createFullClient`, `createLightClient`), an event-emitting engine (`createZevmEngine`), HTTP/WebSocket/IPC JSON-RPC servers, a CLI, and an MCP server (`@tevm/mcp`).

> Migrating from TEVM 1.x's EthereumJS engine? See the [TEVM 2.0 migration guide](docs/node/src/content/docs/guides/migration.mdx) and [native engine notes](docs/native-engine-migration.md).

## Install

**From npm.** The command below installs the [latest npm release](https://registry.npmjs.org/tevm/latest). Check `pnpm list tevm` before choosing examples. For 1.x, start with the [version-pinned starter](https://github.com/evmts/quick-start/tree/0a24fe51fef1b0a622fa05a5b65b5ee926c67f81).

```sh
pnpm add tevm viem
```

**From source.** The examples below target the [2.x workspace](tevm/package.json) and its ZEVM backend. If npm resolves to 1.x, follow the [contributor setup](CONTRIBUTING.md) and run `pnpm build:host` at the repository root. Save the example as `tevm/example.mjs` inside that checkout and run `node tevm/example.mjs` from the root. Node resolves `tevm` to the local package there. Your original project keeps its installed version.

With `@evmts/zevm` installed, `createZevmEngine()` and `createMemoryClient()` load the native Node-API addon in Node.js, Bun, and Deno, and automatically load the compiled `zevm.wasm` reactor from `@evmts/zevm/browser` in browsers. Use a browser bundler that serves the WASM asset referenced by the ZEVM browser module.

```js
import { createMemoryClient } from 'tevm'

// Zero-config: native Node-API in Node.js, compiled ZEVM WASM in browsers
const client = createMemoryClient()
try {
	console.log(await client.getBlockNumber())
} finally {
	await client.tevmClose()
}
```

For runtimes or bundlers that require explicit asset loading, pass the reactor bytes or a compiled `WebAssembly.Module` via the `wasm` option. See [WASM backend options](packages/node/README.md#browsers-and-wasm) for `createWasmBackend()` and custom `ZevmBackend` implementations.

## In-memory client (`createMemoryClient`)

```js
import { createMemoryClient } from 'tevm'
import { parseAbi } from 'viem'

const client = createMemoryClient()
try {
	const deployed = await client.tevmDeploy({
		bytecode: '0x600a600c600039600a6000f3602a60005260206000f3',
	})
	const result = await client.tevmContract({
		address: deployed.createdAddress,
		abi: parseAbi(['function answer() view returns (uint256)']),
		functionName: 'answer',
	})
	console.log(result.data) // 42n
} finally {
	await client.tevmClose()
}
```

Viem public, wallet, and Anvil test actions are attached alongside TEVM actions (`tevmCall`, `tevmContract`, `tevmDeploy`, `tevmSimulate`, `tevmDeal` for ETH and ERC-20 balances, `tevmGetAccount`, `tevmSetAccount`, `tevmMine`, `tevmDumpState`, `tevmLoadState`). Default chain ID is `31337`; each client owns isolated state unless given an existing `engine`.

## Persistent full client (`createFullClient` & `flat_lsm`)

Use `createFullClient` (native Node-API with `@evmts/zevm >= 0.2.0`) to persist state to disk with ZEVM's Nethermind-inspired FlatDB + PathTrie + NativeFlatKv LSM storage (`storageEngine: 'flat_lsm'`) and Engine API methods enabled by default:

```js
import { createFullClient } from 'tevm'

const client = createFullClient({
	datadir: './.zevm-data',
	storageEngine: 'flat_lsm', // default; or 'legacy_disk'
	cacheMb: 512, // minimum 16
	historyRetention: 128,
	allowEngineMethods: true, // default
})

try {
	await client.tevmReady()
	console.log(await client.getBlockNumber())
} finally {
	await client.tevmClose()
}
```

`createFullClient` throws a `TypeError` if `datadir` is empty. Full-client disk options (`datadir`, `storageEngine`, `cacheMb`, `historyRetention`, `era1Dir`, `genesisAllocPath`, `allowEngineMethods`) require the native backend and throw a `TypeError` when combined with `wasm: true`.

## Consensus-verifying light client (`createLightClient`)

Use `createLightClient` (`@evmts/zevm >= 0.2.0`) for a read-only viem public client backed by ZEVM's consensus-verifying WASM light client:

```js
import { createLightClient } from 'tevm'

const client = createLightClient({
	network: 'mainnet',
	consensusRpcUrl: 'https://beacon.example',
	executionRpcUrl: 'https://rpc.example',
})

try {
	await client.tevmReady()
	console.log(await client.getBlockNumber(), (await client.tevmLightStatus()).finalizedSlot)
} finally {
	await client.tevmClose()
}
```

## Engine and events (`createZevmEngine`)

```js
import { createZevmEngine } from 'tevm'

const engine = createZevmEngine({ mining: { auto: false } })
engine.events.on('block', (block) => console.log(block.number))
try {
	await engine.request({ method: 'evm_mine' })
	console.log(await engine.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber"}'))
} finally {
	await engine.close()
}
```

`request` returns a JSON result and throws `NativeRpcError` with the backend `code` and `data`. `rpc` returns the exact response JSON, or `null` for notifications. Requests run through a serialized FIFO queue. `engine.events` is a zero-dependency `EngineEventEmitter` emitting `request`, `response`, `block`, `consoleLog`, `error`, and `close`.

## JSON-RPC server (`@tevm/server`)

```sh
pnpm native:server
```

Starts HTTP and WebSocket JSON-RPC on `127.0.0.1:8545`. The `tevm/server` entry point exports the server helpers for embedding in your own application.

```js
import { createMemoryClient } from 'tevm'
import { createServer, createIpcServer } from 'tevm/server'

const client = createMemoryClient()
await client.tevmReady()
const server = createServer(client)
server.listen(8545, '127.0.0.1')
const ipc = createIpcServer(client)
ipc.listen('/tmp/tevm.sock')
process.once('SIGINT', () => {
	ipc.close()
	server.close(() => {
		void client.tevmClose()
	})
})
```

WebSocket and IPC subscriptions use native block, log, and pending-transaction filters. HTTP forwards batches, notifications, and JSON-RPC errors directly through the ZEVM dispatcher.

## MCP server for AI agents (`@tevm/mcp`)

Give Claude Code, Codex, Cursor, or Antigravity isolated EVM sessions over stdio with 19 tools (forking, multi-file Foundry `solc` compilation, deploy/call/send, impersonation, snapshots/revert, ERC-20 deals, bundle simulation, and bounded `debug_traceCall` traces):

```sh
npx -y @tevm/mcp
```

See the [MCP Server Guide](docs/node/src/content/docs/guides/mcp-server.mdx) and [`packages/mcp/README.md`](packages/mcp/README.md).

## Post-Quantum Cryptography & Hegotá (EIP-8141)

`@tevm/utils`, `@tevm/common`, and `@tevm/node` ship post-quantum cryptography and Hegotá (`BOGOTA` / `EIP-8141`) support:

- **NIST FIPS-204 `ML-DSA` (`MlDsa44`, `MlDsa65`, `MlDsa87`)** & **NIST FIPS-203 `ML-KEM` (`MlKem512`, `MlKem768`, `MlKem1024`)**
- **Keccak-256 `LeanSphincs` V2 (`128f` / `128s`)** — 128-bit stateless hash-based signatures byte-compatible with Voltaire Zig and Guillotine
- **`FrameTransaction` & `Eip8288Claim`** — EIP-8141 Type `0x06` Frame Transactions, EIP-8250 keyed nonces, and `createZevmEngine({ hardfork: 'bogota', postQuantum })`

See the [Post-Quantum & EIP-8141 Guide](docs/node/src/content/docs/guides/post-quantum.mdx).

## The Tevm Ethereum stack

TEVM is the viem-compatible TypeScript execution node in the **[Tevm](https://tevm.sh)** Ethereum stack:

| Layer | Projects | Role |
| --- | --- | --- |
| **Primitives & Crypto** | **[Voltaire](https://voltaire.tevm.sh)** ([`evmts/voltaire`](https://github.com/evmts/voltaire)) | Ethereum primitives, state structures, and native Zig/Rust/TS cryptography |
| **EVM Engines** | **[Guillotine](https://guillotine.tevm.sh)** ([`evmts/guillotine`](https://github.com/evmts/guillotine)), **[guillotine-mini](https://mini.tevm.sh)** ([`evmts/guillotine-mini`](https://github.com/evmts/guillotine-mini)) | High-performance 3-tier Zig `0.17.1` EVM (JIT, Block-STM, OP Stack/Base Denim, Polygon PoS) and minimal spec-first Zig/WASM reference EVM |
| **Execution Nodes** | **[ZEVM](https://zevm.sh)** ([`evmts/zevm`](https://github.com/evmts/zevm)) + `ape-zevm`, **[Tevm](https://tevm.sh)** (`evmts/tevm`, this repo), **[tevm-effect](https://github.com/evmts/tevm-effect)** (`@tevm/effect`) | Embeddable Zig full (`flat_lsm`) & light-client node; viem-compatible TypeScript node & toolkit; Effect 4 dependency-injected node |
| **App Frameworks & Apps** | **[Stax](https://stack.tevm.sh)** ([`evmts/stax`](https://github.com/evmts/stax)), **[Tevm Games](https://games.tevm.sh)** ([`evmts/tevm-games`](https://github.com/evmts/tevm-games)) | Local-first full-stack Ethereum framework, Simulator Studio, and trustless wallet browser; local-first browser arcade with verifiable state channels on Base |
| **Benchmarks** | **[benchmark-methodology](https://github.com/evmts/benchmark-methodology)**, **[evm-client-benchmarks](https://github.com/evmts/evm-client-benchmarks)** | Reproducible cross-client EVM benchmarking methodology and runner |

## Repository map

This repository holds the native host runtime: `packages/*`, `extensions/viem`, the `tevm` facade, `cli/`, `docs/node/` (`https://node.tevm.sh` / `https://tevm.sh`), and the conformance and fuzz suites. Companion packages live in standalone repositories:

| Code | Canonical repository |
| --- | --- |
| Effect 4 DI node (`@tevm/effect`) | [evmts/tevm-effect](https://github.com/evmts/tevm-effect) |
| Bundler plugins (`@tevm/vite-plugin`, `esbuild`, `rollup`, `rspack`, `webpack`, `bun`, `requirejs`, `unplugin`), `@tevm/base-bundler`, `@tevm/bundler-cache`, `@tevm/compiler`, `@tevm/config`, `@tevm/resolutions`, `@tevm/runtime`, `@tevm/solc`, `@tevm/whatsabi`, Rust bundler crates, `@tevm/lsp`, `@tevm/ts-plugin`, VS Code extension | [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler) |
| `@tevm/test-utils`, `@tevm/test-matchers`, `@tevm/test-node` | [evmts/tevm-test](https://github.com/evmts/tevm-test) |
| `@tevm/contract` | [evmts/tevm-contract](https://github.com/evmts/tevm-contract) |
| `@tevm/logger` | [evmts/tevm-logger](https://github.com/evmts/tevm-logger) |
| `@tevm/cli`, `tevm-run` | [evmts/tevm-cli](https://github.com/evmts/tevm-cli) |
| `@tevm/ethers` | [evmts/tevm-ethers](https://github.com/evmts/tevm-ethers) |
| Example apps | [evmts/tevm-examples](https://github.com/evmts/tevm-examples) |

In TEVM 2.0, install Solidity compilers from [evmts/compiler](https://github.com/evmts/compiler) and bundler plugins from [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler) as project `devDependencies`. The core runtime no longer installs these tools or exports `tevm/bundler/*`. See the [TEVM 2.0 migration guide](docs/node/src/content/docs/guides/migration.mdx).

### Copies still kept here

Three paths duplicate a standalone repository on purpose, each with an explicit removal condition:

| Path | Why it stays | Remove when |
| --- | --- | --- |
| `packages/contract` (`@tevm/contract`) | `@tevm/memory-client`, `@tevm/predeploys`, and the `tevm` facade depend on it through `workspace:^`. The registry copy (`1.0.0-rc.151`) predates overload and anonymous-event fixes and resolves incompatible `rc.151` packages ([#2097](https://github.com/evmts/tevm/issues/2097)). | `evmts/tevm-contract` publishes a release containing those fixes against TEVM 2.0 packages. |
| `cli/` (`@tevm/cli`) | Only CLI written against the native engine (`@tevm/server`, `tevmMine({ blocks })`, `tevmSetAccount({ storage })`); imported by the `tevm` binary. | `evmts/tevm-cli` ports this directory against published TEVM 2.0 packages. |
| `test/vitest-matchers/utils.ts` | Loaded as a Vitest setup file by `packages/contract/vitest.config.ts`. | `packages/contract` is removed. |

## Local development from source

Keep the pinned native sibling repositories (`factory/native-dependencies.json`) beside `tevm-monorepo`:

```text
~/tevm-monorepo
~/zevm
~/voltaire
~/guillotine-mini
~/guillotine
```

Use Node from `.nvmrc`, pnpm from `package.json`, Rust (required by ZEVM's addon build for Voltaire's Rust crypto), and pinned tools from `mise.toml`:

```sh
nvm use
mise install
pnpm install
pnpm factory:preflight
pnpm build:host
```

Rebuild ZEVM's native Node-API addon after local Zig changes:

```sh
mise exec -- node scripts/factory/build-native.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contributor workflows and gates, [AGENTS.md](AGENTS.md) for the coding-agent contract, and [MAINTAINERS.md](MAINTAINERS.md) for maintainer operations.

## Contributor infrastructure (Smithers Cloud)

TEVM uses **[Smithers](https://smithers.sh)** for repository CI, cached native builds, and release automation (not required at runtime by TEVM consumers):

- **Public Coding Factory**: [smithers.sh/evmts/tevm](https://smithers.sh/evmts/tevm) (two-way GitHub mirror, Maintainer/Contributor/Viewer views, and an interactive native ZEVM playground)
- **Repository MCP Server**: `https://smithers.sh/evmts/tevm/mcp` (OAuth 2.1 + PKCE for repository issues, TODOs, and Changes)
- **Shared Build Object Store**: `https://build.smithers.sh` (read-only cache hits for untrusted contributors; isolated write tokens for trusted sandboxes)
- **Uphill Metrics**: `.agents/uphill/` scoring Footprint, Quality, Architecture, and Factory Health
- **Engineering Wiki & Mythical History**: [`.smithers/wiki/README.md`](.smithers/wiki/README.md) and [`.smithers/history/MYTHICAL.md`](.smithers/history/MYTHICAL.md)
- **LLM Documentation Index**: [`docs/node/public/llms.txt`](docs/node/public/llms.txt) (`https://node.tevm.sh/llms.txt`)
