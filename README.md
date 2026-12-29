# TEVM

TEVM (`tevm@2.0.0`) is a TypeScript/JavaScript Ethereum execution node and developer toolkit for Node.js, Bun, Deno, and browsers. It wraps **[ZEVM](https://zevm.sh)** (`@evmts/zevm`, combining **Voltaire** primitives/state with **Guillotine Mini** bytecode execution) and pluggable WebAssembly backends, exposing them through viem-compatible clients (`createMemoryClient`, `createFullClient`, `createLightClient`), an event-emitting engine (`createZevmEngine`), HTTP/WebSocket/IPC JSON-RPC servers, a CLI, and an MCP server (`@tevm/mcp`).

> Migrating from TEVM 1.x's EthereumJS engine? See the [TEVM 2.0 migration guide](docs/node/src/content/docs/guides/migration.mdx) and [native engine notes](docs/native-engine-migration.md).

## First transaction from the public registry

This checkout documents TEVM 2.0. The npm `latest` tag still points to `1.0.0-next.149` as of December 29, 2026. An unconstrained installation can mix incompatible prereleases. The [1.x packaging fix](docs/registry-consumers.md#testing-the-1x-npm-fix) is staged for verification. For a working 1.x project, retain your lockfile and follow the [migration guide](docs/node/src/content/docs/guides/migration.mdx) before switching engines.

We schedule [daily checks of published packages](https://github.com/evmts/tevm/actions/workflows/registry-consumers.yml) and [check staged archives](docs/registry-consumers.md#testing-packed-20-candidates) separately. If you maintain a library that embeds TEVM, [replay the Deployoor failure](docs/registry-consumers.md#replaying-deployoors-install) through its published client, including a comparison with the EDR release.

In an empty project with Node.js 24 and npm 11, install all five packages together. Keep the resulting lockfile.

```sh
npm install --save-exact --ignore-scripts --no-audit --no-fund tevm@1.0.0-next.149 viem@2.46.0 @tevm/actions@1.0.0-next.149 @ethereumjs/evm@10.1.3 @tevm/memory-client@1.0.0-next.148
```

Run the [pinned npm example](docs/node/src/content/docs/start/quickstart.mdx#standalone-npm-example) to mine a transfer, or skip to `example.mjs` below to also exercise contract calls and reverts.

### Historical install for npm, pnpm and Yarn

To replay the original 1.x installation, start in a separate empty directory outside this workspace with Node.js 24. The following time cutoff selects dependencies available together on October 7, 2025. Use it only for this isolated example. It excludes subsequent security updates. Review and audit the resulting lockfile before reusing it.

Save as `package.json`.

```json
{
  "private": true,
  "dependencies": { "tevm": "1.0.0-next.149", "viem": "2.37.13" }
}
```

Choose one installation command. The pnpm and Yarn age settings take minutes.

```sh
# npm 11
npm install --before=2025-10-07T00:00:00Z --ignore-scripts --no-audit --no-fund

# pnpm 10.33.4
minutes=$(node -p 'Math.floor((Date.now() - Date.parse("2025-10-07T00:00:00Z")) / 60000)')
printf 'minimumReleaseAge: %s\n' "$minutes" > pnpm-workspace.yaml
pnpm install --ignore-scripts

# Yarn 4.19.0 with the node-modules linker
minutes=$(node -p 'Math.floor((Date.now() - Date.parse("2025-10-07T00:00:00Z")) / 60000)')
YARN_NPM_MINIMAL_AGE_GATE="$minutes" YARN_NODE_LINKER=node-modules YARN_ENABLE_SCRIPTS=false YARN_ENABLE_IMMUTABLE_INSTALLS=false yarn install
```

Save this as `example.mjs` and run `node example.mjs`. It mines a transfer, calls a contract returning 42, verifies a revert and checks that the recipient still has 1 ETH. No RPC endpoint is required.

<!-- registry-example -->
```js
import assert from 'node:assert/strict'
import { createMemoryClient } from 'tevm'
import { parseEther } from 'viem'

const client = createMemoryClient({ miningConfig: { type: 'manual' } })
try {
	const from = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266'
	const to = '0x1111111111111111111111111111111111111111'
	const value = parseEther('1')
	await client.tevmSetAccount({ address: from, balance: value * 10n })
	const { txHash } = await client.tevmCall({ from, to, value, addToMempool: true })
	await client.tevmMine({ blocks: 1 })
	const receipt = await client.getTransactionReceipt({ hash: txHash })
	assert.equal(receipt.status, 'success')
	assert.equal(await client.getBalance({ address: to }), value)

	const address = '0x2222222222222222222222222222222222222222'
	await client.tevmSetAccount({ address, deployedBytecode: '0x602a60005260206000f3' })
	const result = await client.request({ method: 'eth_call', params: [{ to: address }, 'latest'] })
	assert.equal(BigInt(result), 42n)
	await client.tevmSetAccount({ address, deployedBytecode: '0x60006000fd' })
	await assert.rejects(client.request({ method: 'eth_call', params: [{ to: address }, 'latest'] }), /revert/i)
	assert.equal(await client.getBalance({ address: to }), value)
	console.log({ status: receipt.status, balance: value, answer: BigInt(result) })
} finally {
	await client.tevmClose?.()
}
```

To run this example against the isolated 2.0 candidate, use `createMemoryClient({ mining: { auto: false } })` for manual mining. The `tevmClose` call releases the 2.0 engine. [Run the consumer checks](docs/registry-consumers.md) to see the resolved versions for each manager.

## Install

The remaining examples use the 2.0 source checkout. Follow the [contributor setup](CONTRIBUTING.md#quick-start) with Node.js 24, run `mise exec -- pnpm build:native` and `pnpm build:host`, and run the examples from `tevm/`.

With `@evmts/zevm` installed, `createZevmEngine()` and `createMemoryClient()` load the native Node-API addon in Node.js, Bun, and Deno, and automatically load the compiled `zevm.wasm` reactor from `@evmts/zevm/browser` in browsers. Use a browser bundler that serves the WASM asset referenced by the ZEVM browser module.

```js
import { createMemoryClient } from '@tevm/memory-client'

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
import { createMemoryClient } from '@tevm/memory-client'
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

## Full-client storage

The [ZEVM changelog](https://github.com/evmts/zevm/blob/main/CHANGELOG.md) places full-client storage in 0.3.0. The published `@evmts/zevm@0.2.0` used by the 2.0 candidate has no verified close-and-reopen path. Use the in-memory client for the registry examples.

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
import { createZevmEngine } from '@tevm/node'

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

Starts HTTP and WebSocket JSON-RPC on `127.0.0.1:8545`. Embed servers programmatically with `@tevm/server`:

```js
import { createMemoryClient } from '@tevm/memory-client'
import { createServer, createIpcServer } from '@tevm/server'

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

Start with the [contributor quick start](CONTRIBUTING.md#quick-start) and
[build the native ZEVM addon](docs/native-engine-migration.md#native-development).
Then run the server from the repository root.

```sh
pnpm --filter @tevm/mcp build
node packages/mcp/dist/cli.js
```

The npm registry currently lists only a placeholder for `@tevm/mcp`. Configure your client to run Node with the absolute path to the built CLI.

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
| **App Frameworks & Apps** | **[Stax](https://github.com/evmts/stax)**, **[Tevm Games](https://games.tevm.sh)** ([`evmts/tevm-games`](https://github.com/evmts/tevm-games)) | Local-first full-stack Ethereum framework, Simulator Studio, and trustless wallet browser; local-first browser arcade with verifiable state channels on Base |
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
| `packages/contract` (`@tevm/contract`) | `@tevm/memory-client`, `@tevm/predeploys`, `cli/`, and the `tevm` facade depend on it through `workspace:^`. The registry copy (`1.0.0-rc.151`) predates overload and anonymous-event fixes and resolves incompatible `rc.151` packages ([#2097](https://github.com/evmts/tevm/issues/2097)). | `evmts/tevm-contract` publishes a release containing those fixes against TEVM 2.0 packages. |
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
node scripts/factory/checkout-native.mjs
node scripts/factory/bootstrap.mjs --install
node scripts/factory/preflight.mjs --mode core
pnpm build:host
```

Bootstrap initializes `vendor/flows`, installs the dependencies and links the `smthrs` CLI that the Git hooks use. Check out the native sources first so pnpm links ZEVM's platform package from the sibling workspace. If you installed dependencies first, rerun `mise exec -- pnpm install --frozen-lockfile` after checkout.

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
