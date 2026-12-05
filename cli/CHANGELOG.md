# @tevm/cli

## 2.0.0

### Major Changes

- 9d32c99: TEVM 2.0 GA ships the native ZEVM engine on Node.js (Node 20.11+, Bun, Deno) and zero-config WebAssembly execution in browsers and workers, replacing the retired EthereumJS runtime.

  Highlights in 2.0.0:
  - **Trustless WASM Light Client (`@tevm/node`, `@tevm/memory-client`, `tevm`):** Added `createLightClientBackend` and `createLightClient` exposing ZEVM's 441 KiB gzip consensus-verifying light client through standard viem `publicActions`.
  - **Portable Native Loading & Non-Blocking RPC (`@tevm/node`):** Dynamic ESM fallback unlocks Node 20 LTS, Bun, and Deno without requiring `process.getBuiltinModule`, automatically uses `native.rpcAsync` when available, forwards `fork.cacheDir` / `fetch` / `hardfork` / `postQuantum` cleanly, and removes silent configuration no-ops.
  - **ERC-20 `tevmDeal` & Open-Source `tevmSimulate` (`@tevm/actions`, `@tevm/memory-client`, `@tevm/viem`, `tevm`):** Extended `tevmDeal` with automatic ERC-20 balance storage-slot discovery (stateless `eth_call` override probing across Solidity, Vyper, Solady, and ERC-7201 layouts) and added `tevmSimulate` for multi-call bundle simulation with decoded return values, revert reasons, asset changes, and optional `prestateTracer`/`callTracer` output.
  - **AI Agent EVM Sandbox (`@tevm/mcp`):** Added `evm_impersonate`, `evm_snapshot`, `evm_revert`, `evm_deal_erc20`, `evm_simulate_bundle`, multi-tracer `evm_trace_call` (with snapshot-replay fallback), multi-file / `foundry.toml` project compilation confined to `allowedProjectRoots`, and a bundled `SKILL.md`.
  - **Lean Core Facade & Slim CLI (`tevm`, `@tevm/cli`):** Removed stale `1.0.0-rc.151` bundler/compiler runtime dependencies (`solc`, `effect`, `commander`, `glob`, and `tevm/bundler/*`) from `tevm` — install Solidity compiler/bundler tools from `evmts/compiler` or `evmts/tevm-bundler` as project `devDependencies`. Reduced `@tevm/cli` from 28 to 11 runtime dependencies and added `scripts/codemod/v1-to-v2.mjs` for automated TypeScript-AST migration.

### Minor Changes

- Update `@tevm/cli` (`tevm serve --chain-id` and `loadViemClient`) to resolve all 700+ chains exported by `@tevm/common` canonically via `getCommonByChainId(chainId)` instead of the legacy 17-chain map.

### Patch Changes

- Updated dependencies [9d32c99]
  - @tevm/common@2.0.0
  - @tevm/contract@2.0.0
  - @tevm/memory-client@2.0.0
  - @tevm/server@2.0.0
  - @tevm/utils@2.0.0

## 1.0.0-rc.156

### Patch Changes

- Updated dependencies
  - @tevm/memory-client@1.0.0-rc.156
  - @tevm/actions@1.0.0-rc.156
  - @tevm/common@1.0.0-rc.156
  - @tevm/contract@1.0.0-rc.156
  - @tevm/server@1.0.0-rc.156
  - @tevm/utils@1.0.0-rc.156

## 1.0.0-rc.155

### Patch Changes

- 4fe6241: Fix `ForkError` plain-object cause wrapping so constructing `ForkError` with an `{ code, message }` cause no longer throws `TypeError: Cannot construct BaseError instances directly`, tighten `invariant` condition typing from `any` to `unknown`, remove explicit `any` and unused `@ts-expect-error` directives across `@tevm/cli`, and fix forked editor script brace generation in `generateTemplates`.
- Updated dependencies [4fe6241]
  - @tevm/utils@1.0.0-rc.155
  - @tevm/actions@1.0.0-rc.155
  - @tevm/common@1.0.0-rc.155
  - @tevm/contract@1.0.0-rc.155
  - @tevm/memory-client@1.0.0-rc.155
  - @tevm/server@1.0.0-rc.155

## 1.0.0-rc.154

### Major Changes

- 138aae1: Replace the JavaScript execution stack with ZEVM's native node, built from sibling ZEVM, Voltaire and Guillotine Mini sources. Expose serialized JSON-RPC and lifecycle/block events, viem memory clients, ethers integration, and HTTP/WebSocket/IPC servers. Remove EthereumJS dependencies and the old internal VM/state/transaction packages and facade exports.

  This is a breaking engine and public API migration. Native addons are required for in-process execution; browsers connect through JSON-RPC. State dumps, CLI sessions and direct mutable engine APIs change. See `docs/native-engine-migration.md` for supported replacements and removed surfaces.

### Patch Changes

- 48b37fa: Harden package manifests, exports, documentation, and runtime hygiene for publishing:
  - Fix blank-line and Windows path handling in `@tevm/config` `remappings.txt` loading
  - Remove stray debug `console.log` from `@tevm/unplugin` and stale debug scripts from `@tevm/viem` and `@tevm/ts-plugin`
  - Add CommonJS `require` export mapping to `@tevm/mcp` so `publint --strict` and `attw --pack` pass across ESM and CJS
  - Remove unused runtime and development dependencies across `@tevm/server`, `@tevm/http-client`, `@tevm/actions`, `@tevm/viem`, and `@tevm/cli`
  - Sync `tevm/jsr.json` exports with the native ZEVM facade surface and update package READMEs and descriptions

- a3c2cd0: `tevm` and `@tevm/cli` now depend on the bundler packages (`@tevm/base-bundler`, `@tevm/bundler-cache`, `@tevm/compiler`, `@tevm/config`, `@tevm/solc`, `@tevm/ts-plugin` and the bundler plugins) through the npm range `^1.0.0-rc.151` instead of a workspace link. Those packages, with `@tevm/effect`, `@tevm/logger`, `@tevm/ethers`, `@tevm/test-utils`, `@tevm/lsp`, `tevm-run` and the example apps, are now developed in `evmts/tevm-bundler`, `evmts/tevm-logger`, `evmts/tevm-ethers`, `evmts/tevm-test`, `evmts/tevm-cli` and `evmts/tevm-examples`. The `tevm/bundler/*` entry points are unchanged.
- Updated dependencies [30e5e79]
- Updated dependencies [266283a]
- Updated dependencies [266283a]
- Updated dependencies [12f49fd]
- Updated dependencies [f3fee97]
- Updated dependencies [6401089]
- Updated dependencies [138aae1]
- Updated dependencies [48b37fa]
- Updated dependencies [1d0e6ae]
- Updated dependencies [266283a]
- Updated dependencies [42a8f85]
  - @tevm/memory-client@1.0.0-rc.154
  - @tevm/server@1.0.0-rc.154
  - @tevm/contract@1.0.0-rc.154
  - @tevm/utils@1.0.0-rc.154
  - @tevm/actions@1.0.0-rc.154
  - @tevm/common@1.0.0-rc.154

## 1.0.0-rc.151

### Patch Changes

- 2d9d44b: bumping potentially one last time before release
- 725f0ae: Bug fixes to lots of packages done with ai and no changeset
- Updated dependencies [2d9d44b]
- Updated dependencies [725f0ae]
  - @tevm/memory-client@1.0.0-rc.151
  - @tevm/actions@1.0.0-rc.151
  - @tevm/utils@1.0.0-rc.151
  - @tevm/base-bundler@1.0.0-rc.151
  - @tevm/bundler-cache@1.0.0-rc.151
  - @tevm/config@1.0.0-rc.151
  - @tevm/common@1.0.0-rc.151
  - @tevm/jsonrpc@1.0.0-rc.151
  - @tevm/server@1.0.0-rc.151

## 1.0.0-next.148

### Patch Changes

- c337f69: Internal release
- Updated dependencies [826c7fa]
- Updated dependencies [9e0e1cd]
- Updated dependencies [c337f69]
- Updated dependencies [05fa934]
  - @tevm/actions@1.0.0-next.148
  - @tevm/bundler-cache@1.0.0-next.148
  - @tevm/base-bundler@1.0.0-next.148
  - @tevm/config@1.0.0-next.148
  - @tevm/memory-client@1.0.0-next.148
  - @tevm/jsonrpc@1.0.0-next.148
  - @tevm/common@1.0.0-next.148
  - @tevm/server@1.0.0-next.148
  - @tevm/utils@1.0.0-next.148

## 1.0.0-next.147

### Patch Changes

- Updated dependencies [a360683]
  - @tevm/actions@1.0.0-next.147
  - @tevm/memory-client@1.0.0-next.147
  - @tevm/server@1.0.0-next.147

## 1.0.0-next.146

### Patch Changes

- c1a3cda: pnpm up --latest all packages
- Updated dependencies [c1a3cda]
  - @tevm/bundler-cache@1.0.0-next.146
  - @tevm/base-bundler@1.0.0-next.146
  - @tevm/config@1.0.0-next.146
  - @tevm/memory-client@1.0.0-next.146
  - @tevm/actions@1.0.0-next.146
  - @tevm/jsonrpc@1.0.0-next.146
  - @tevm/common@1.0.0-next.146
  - @tevm/server@1.0.0-next.146
  - @tevm/utils@1.0.0-next.146

## 1.0.0-next.145

### Patch Changes

- @tevm/actions@1.0.0-next.145
- @tevm/memory-client@1.0.0-next.145
- @tevm/server@1.0.0-next.145

## 1.0.0-next.144

### Patch Changes

- @tevm/actions@1.0.0-next.144
- @tevm/memory-client@1.0.0-next.144
- @tevm/server@1.0.0-next.144

## 1.0.0-next.143

### Patch Changes

- Updated dependencies [ead0e33]
- Updated dependencies [a6ee30b]
- Updated dependencies [92bde4c]
  - @tevm/actions@1.0.0-next.143
  - @tevm/memory-client@1.0.0-next.143
  - @tevm/server@1.0.0-next.143

## 1.0.0-next.142

### Patch Changes

- 407646e: BUmp every package
- Updated dependencies [407646e]
  - @tevm/base-bundler@1.0.0-next.142
  - @tevm/bundler-cache@1.0.0-next.142
  - @tevm/config@1.0.0-next.142
  - @tevm/actions@1.0.0-next.142
  - @tevm/common@1.0.0-next.142
  - @tevm/jsonrpc@1.0.0-next.142
  - @tevm/memory-client@1.0.0-next.142
  - @tevm/server@1.0.0-next.142
  - @tevm/utils@1.0.0-next.142

## 1.0.0-next.141

### Patch Changes

- Updated dependencies [2e20a42]
  - @tevm/actions@1.0.0-next.141
  - @tevm/memory-client@1.0.0-next.141
  - @tevm/server@1.0.0-next.141

## 1.0.0-next.140

### Patch Changes

- Updated dependencies [3e2bead]
- Updated dependencies [7751df4]
  - @tevm/memory-client@1.0.0-next.140
  - @tevm/actions@1.0.0-next.140
  - @tevm/server@1.0.0-next.140
  - @tevm/base-bundler@1.0.0-next.140
  - @tevm/bundler-cache@1.0.0-next.140

## 1.0.0-next.139

### Patch Changes

- @tevm/base-bundler@1.0.0-next.139
- @tevm/bundler-cache@1.0.0-next.139
- @tevm/actions@1.0.0-next.139
- @tevm/memory-client@1.0.0-next.139
- @tevm/server@1.0.0-next.139

## 1.0.0-next.138

### Patch Changes

- 37d9d8f: Fix \_\_dirname error

## 1.0.0-next.137

### Patch Changes

- f928ce1: Fix broken typescript build of cli

## 1.0.0-next.136

### Patch Changes

- 4181dc3: Fix bad publish

## 1.0.0-next.135

### Patch Changes

- 7967f6d: Fixed bug with cli dist not being published

## 1.0.0-next.134

### Minor Changes

- 9c7ec0e: Add serve command

### Patch Changes

- @tevm/base-bundler@1.0.0-next.134
- @tevm/bundler-cache@1.0.0-next.134
- @tevm/actions@1.0.0-next.134
- @tevm/memory-client@1.0.0-next.134
- @tevm/server@1.0.0-next.134

## 1.0.0-next.133

### Patch Changes

- Updated dependencies [7134c77]
  - @tevm/actions@1.0.0-next.133
  - @tevm/memory-client@1.0.0-next.133
  - @tevm/server@1.0.0-next.133

## 1.0.0-next.132

### Patch Changes

- Updated dependencies [bda9ff4]
- Updated dependencies [5c1da73]
- Updated dependencies [b6d85c8]
- Updated dependencies [3461670]
  - @tevm/actions@1.0.0-next.132
  - @tevm/memory-client@1.0.0-next.132
  - @tevm/server@1.0.0-next.132
  - @tevm/common@1.0.0-next.132
