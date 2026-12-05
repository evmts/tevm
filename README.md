# TEVM

TEVM is a thin TypeScript/JavaScript wrapper around [ZEVM](https://github.com/evmts/zevm) and pluggable WASM-based EVM backends, exposing them through viem clients, an event emitter, and HTTP, WebSocket, and IPC JSON-RPC servers. ZEVM (powered by Voltaire primitives/state and Guillotine Mini bytecode execution) owns execution, mining, transaction admission, receipts, filters, snapshots, and fork state; TEVM stays razor-thin on top.

This checkout contains a breaking native-engine migration. Previously published JavaScript-engine releases do not implement this API. See [the migration guide](docs/native-engine-migration.md).

## Local setup

Keep these repositories beside each other:

```text
~/tevm-monorepo
~/zevm
~/voltaire
~/guillotine-mini
```

Use Node from `.nvmrc`, pnpm from `package.json`, and tools from `mise.toml`:

```sh
nvm use
mise install
pnpm install
pnpm factory:preflight
pnpm build:host
```

The install build compiles ZEVM's Node-API addon from the sibling Zig sources. `build:host` builds the native client, RPC servers, adapters, and MCP packages with clean declarations. To rebuild the addon after native changes:

```sh
mise exec -- node scripts/factory/build-native.mjs
```

With `@evmts/zevm` installed, `createZevmEngine()` and `createMemoryClient()` use the native Node-API addon in Node.js (`>= 22.12`) and automatically load the compiled `zevm.wasm` reactor from `@evmts/zevm/browser` in browsers. Use a browser bundler that serves the WASM asset referenced by the ZEVM browser module.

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

For runtimes or bundlers that require explicit asset loading, pass the reactor bytes or a compiled `WebAssembly.Module` as the `wasm` option. See the [WASM backend options](packages/node/README.md#browsers-and-wasm) for `createWasmBackend()` and custom JSON-RPC backends.

## In-memory client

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

Viem public, wallet, and test actions are attached to the client. Calls use the native JSON-RPC implementation; supported methods and error behavior follow ZEVM. The default chain ID is 31337. Each client creates isolated native state unless given an existing engine.

## Engine and events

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

`request` returns a JSON result and throws `NativeRpcError` with the native `code` and `data`. `rpc` returns the exact response JSON, or `null` for notifications. Requests are serialized. The wrapper emits `request`, `response`, `block`, and `close`; block listeners also observe native interval mining.

## JSON-RPC server

```sh
pnpm native:server
```

This starts HTTP and WebSocket on `127.0.0.1:8545`. Browsers can connect to this server with viem's `http` or `webSocket` transport, or run in-process by plugging a WASM EVM `backend` into `createZevmEngine` / `createMemoryClient`.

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

WebSocket and IPC subscriptions use native block, log, and pending-transaction filters. HTTP passes batches, notifications, and JSON-RPC errors through the native dispatcher.

## Post-Quantum Cryptography & Hegotá (EIP-8141)

`@tevm/utils`, `@tevm/common`, and `@tevm/node` ship first-class post-quantum cryptography and Hegotá (`BOGOTA` / `EIP-8141`) support:

- **NIST FIPS-204 `ML-DSA` (`MlDsa44`, `MlDsa65`, `MlDsa87`)** & **NIST FIPS-203 `ML-KEM` (`MlKem512`, `MlKem768`, `MlKem1024`)**
- **Keccak-256 `LeanSphincs` V2 (`128f` / `128s`)** — 128-bit stateless hash-based signatures byte-identical to Voltaire Zig and Guillotine
- **`FrameTransaction` & `Eip8288Claim`** — EIP-8141 Type `0x06` Frame Transactions, EIP-8250 keyed nonces, and `createZevmEngine({ hardfork: 'bogota', postQuantum })`

See the [Post-Quantum & EIP-8141 Guide](docs/node/src/content/docs/guides/post-quantum.mdx).

## Repository map

This repository holds the native engine host: `packages/*`, `extensions/viem`, the `tevm` facade, `cli/`, the docs sites, and the conformance and fuzz suites. Everything else lives in a standalone repository. Send issues and pull requests for those packages there.

| Code                                                                                                                                                                                                                                                                                                                                                                | Canonical repository                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Bundler plugins (`@tevm/vite-plugin`, `esbuild`, `rollup`, `rspack`, `webpack`, `bun`, `requirejs`, `unplugin`), `@tevm/base-bundler`, `@tevm/bundler-cache`, `@tevm/compiler`, `@tevm/config`, `@tevm/resolutions`, `@tevm/runtime`, `@tevm/solc`, `@tevm/whatsabi`, the `*-rs` Rust crates, `@tevm/effect`, `@tevm/lsp`, `@tevm/ts-plugin`, the VS Code extension | [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler)   |
| `@tevm/test-utils`, `@tevm/test-matchers`, `@tevm/test-node`                                                                                                                                                                                                                                                                                                        | [evmts/tevm-test](https://github.com/evmts/tevm-test)         |
| `@tevm/contract`                                                                                                                                                                                                                                                                                                                                                    | [evmts/tevm-contract](https://github.com/evmts/tevm-contract) |
| `@tevm/logger`                                                                                                                                                                                                                                                                                                                                                      | [evmts/tevm-logger](https://github.com/evmts/tevm-logger)     |
| `@tevm/cli`, `tevm-run`                                                                                                                                                                                                                                                                                                                                             | [evmts/tevm-cli](https://github.com/evmts/tevm-cli)           |
| `@tevm/ethers`                                                                                                                                                                                                                                                                                                                                                      | [evmts/tevm-ethers](https://github.com/evmts/tevm-ethers)     |
| Example apps                                                                                                                                                                                                                                                                                                                                                        | [evmts/tevm-examples](https://github.com/evmts/tevm-examples) |

In TEVM 2.0, install Solidity compilers from [evmts/compiler](https://github.com/evmts/compiler) and bundler plugins from [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler) as project `devDependencies`. The core runtime no longer installs these tools or exports `tevm/bundler/*`. The planned integration for Solidity bundling is a VibeLang plugin. See the [TEVM 2.0 migration guide](docs/node/src/content/docs/guides/migration.mdx).

The Rust toolchain is required because ZEVM's addon build runs `cargo` for Voltaire's Rust crypto.

### Copies still kept here

Three paths duplicate a standalone repository on purpose. Each has a removal condition.

| Path                                   | Why it stays                                                                                                                                                                                                                                                                                                                                                          | Remove when                                                                                                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/contract` (`@tevm/contract`) | `@tevm/memory-client`, `@tevm/predeploys`, `cli/` and the `tevm` facade depend on it through `workspace:^`. The registry copy (`1.0.0-rc.151`) predates the overload and anonymous-event fixes and resolves the registry `@tevm/utils` and `@tevm/errors` `rc.151`, which do not match the native packages here ([#2097](https://github.com/evmts/tevm/issues/2097)). | evmts/tevm-contract publishes a release that contains those fixes and this repository publishes `@tevm/utils` and `@tevm/errors` at a version that release accepts. Then replace `workspace:^` with the registry range and delete the directory. |
| `cli/` (`@tevm/cli`)                   | It is the only CLI written against the native engine (`@tevm/server`, `tevmMine({ blocks })`, `tevmSetAccount({ storage })`). The `tevm` binary imports it. evmts/tevm-cli still targets the published JavaScript-engine API and did not port this code.                                                                                                              | The native `@tevm/actions`, `@tevm/memory-client` and `@tevm/server` are published and evmts/tevm-cli ports this directory against them.                                                                                                         |
| `test/vitest-matchers/utils.ts`        | `packages/contract/vitest.config.ts` loads it as a setup file. It is one file, not the `@tevm/test-matchers` package.                                                                                                                                                                                                                                                 | `packages/contract` is removed.                                                                                                                                                                                                                  |

See [CONTRIBUTING.md](CONTRIBUTING.md) for repository gates, [AGENTS.md](AGENTS.md) for the contributor contract, and [MAINTAINERS.md](MAINTAINERS.md) for the Smithers Cloud maintainer runbook.

## Public Smithers Cloud Coding Factory

TEVM is built publicly on **Smithers Cloud** with two-way GitHub mirroring:

- **Public Factory & Personalized UI**: [smithers.sh/evmts/tevm](https://smithers.sh/evmts/tevm) (tailored views for Maintainers, Contributors, and Viewers, plus an interactive native ZEVM bytecode playground)
- **Public Authenticated MCP Server**: `https://smithers.sh/evmts/tevm/mcp` (OAuth 2.1 + PKCE so agents can create artifacts, TODOs, issues, Changes/PRs, and changeset stacks directly against Smithers Cloud)
- **Shared Build Object Store**: `https://build.smithers.sh` (split read/write credentials: untrusted contributors get fast read-only cache hits and cannot poison the cache or skip gates)
- **Lighthouse Backpressure Audit**: Uphill metrics in `.agents/uphill/` scoring Footprint, Quality, Architecture, and Factory & Trust
- **Engineering Wiki & Mythical History**: [`.smithers/wiki/README.md`](.smithers/wiki/README.md) (Obsidian-compatible) and [`.smithers/history/MYTHICAL.md`](.smithers/history/MYTHICAL.md)
- **LLM Documentation Index**: `docs/node/public/llms.txt` (`https://node.tevm.sh/llms.txt`)
