# @tevm/server

## 2.0.0

### Major Changes

- 9d32c99: TEVM 2.0 GA ships the native ZEVM engine on Node.js (Node 20.11+, Bun, Deno) and zero-config WebAssembly execution in browsers and workers, replacing the retired EthereumJS runtime.

  Highlights in 2.0.0:
  - **Trustless WASM Light Client (`@tevm/node`, `@tevm/memory-client`, `tevm`):** Added `createLightClientBackend` and `createLightClient` exposing ZEVM's 441 KiB gzip consensus-verifying light client through standard viem `publicActions`.
  - **Portable Native Loading & Non-Blocking RPC (`@tevm/node`):** Dynamic ESM fallback unlocks Node 20 LTS, Bun, and Deno without requiring `process.getBuiltinModule`, automatically uses `native.rpcAsync` when available, forwards `fork.cacheDir` / `fetch` / `hardfork` / `postQuantum` cleanly, and removes silent configuration no-ops.
  - **ERC-20 `tevmDeal` & Open-Source `tevmSimulate` (`@tevm/actions`, `@tevm/memory-client`, `@tevm/viem`, `tevm`):** Extended `tevmDeal` with automatic ERC-20 balance storage-slot discovery (stateless `eth_call` override probing across Solidity, Vyper, Solady, and ERC-7201 layouts) and added `tevmSimulate` for multi-call bundle simulation with decoded return values, revert reasons, asset changes, and optional `prestateTracer`/`callTracer` output.
  - **AI Agent EVM Sandbox (`@tevm/mcp`):** Added `evm_impersonate`, `evm_snapshot`, `evm_revert`, `evm_deal_erc20`, `evm_simulate_bundle`, multi-tracer `evm_trace_call` (with snapshot-replay fallback), multi-file / `foundry.toml` project compilation confined to `allowedProjectRoots`, and a bundled `SKILL.md`.
  - **Lean Core Facade & Slim CLI (`tevm`, `@tevm/cli`):** Removed stale `1.0.0-rc.151` bundler/compiler runtime dependencies (`solc`, `effect`, `commander`, `glob`, and `tevm/bundler/*`) from `tevm` — install Solidity compiler/bundler tools from `evmts/compiler` or `evmts/tevm-bundler` as project `devDependencies`. Reduced `@tevm/cli` from 28 to 11 runtime dependencies and added `scripts/codemod/v1-to-v2.mjs` for automated TypeScript-AST migration.

### Patch Changes

- Updated dependencies [9d32c99]
  - @tevm/errors@2.0.0
  - @tevm/jsonrpc@2.0.0
  - @tevm/memory-client@2.0.0
  - @tevm/node@2.0.0

## 1.0.0-rc.156

### Patch Changes

- Updated dependencies
  - @tevm/node@1.0.0-rc.156
  - @tevm/memory-client@1.0.0-rc.156
  - @tevm/errors@1.0.0-rc.156
  - @tevm/jsonrpc@1.0.0-rc.156

## 1.0.0-rc.155

### Patch Changes

- Updated dependencies [4fe6241]
  - @tevm/errors@1.0.0-rc.155
  - @tevm/jsonrpc@1.0.0-rc.155
  - @tevm/memory-client@1.0.0-rc.155
  - @tevm/node@1.0.0-rc.155

## 1.0.0-rc.154

### Major Changes

- 30e5e79: - ZEVM validates RPC responses, isolates observer failures, and uses the submitted request for response events and Solidity console logs. The native backend loads in CommonJS, and the `tevm` facade exports the engine event types. With an injected backend or engine and no configured chain, `client.chain` is undefined. Use `client.getChainId()` to read the ID.
  - HTTP enforces byte limits on request bodies. IPC and WebSocket servers throw `RangeError` at construction for invalid subscription limits, accept `Infinity` for unlimited subscriptions, and clean up expired filters. MCP tools distinguish pending transactions from mined receipts. Error serialization and cause traversal handle circular references.
  - Solidity tooling preserves rooted remappings, resolves imports from Solidity syntax, and retains anonymous events in generated bindings and declarations. Matching bundled solc versions load locally. Declaration sidecars allow Solidity compilation, and proxy ABI resolution keeps the requested account’s address and bytecode together.
  - `tevm-run` forwards script arguments and logs only the script path.
- 138aae1: Replace the JavaScript execution stack with ZEVM's native node, built from sibling ZEVM, Voltaire and Guillotine Mini sources. Expose serialized JSON-RPC and lifecycle/block events, viem memory clients, ethers integration, and HTTP/WebSocket/IPC servers. Remove EthereumJS dependencies and the old internal VM/state/transaction packages and facade exports.

  This is a breaking engine and public API migration. Native addons are required for in-process execution; browsers connect through JSON-RPC. State dumps, CLI sessions and direct mutable engine APIs change. See `docs/native-engine-migration.md` for supported replacements and removed surfaces.

### Patch Changes

- 12f49fd: Fix three edge-case bugs uncovered by the new multi-engine fuzz suite:
  - `@tevm/node`: return canonical JSON-RPC `-32700` Parse error when raw `engine.rpc` input contains unescaped NUL bytes instead of throwing a C-string FFI `TypeError`.
  - `@tevm/server`: enforce `maxBodySize` on trailing incomplete UTF-8 byte sequences flushed by `StringDecoder.end()` in `getRequestBody`.
  - `@tevm/mcp`: guard `toolSchemas` lookup with `Object.hasOwn` in `executeTool` so prototype property names (`__proto__`, `constructor`, `toString`) cleanly reject as unknown tools, and guard zero-length tail slicing in `evm_trace_call`.

- 48b37fa: Harden package manifests, exports, documentation, and runtime hygiene for publishing:
  - Fix blank-line and Windows path handling in `@tevm/config` `remappings.txt` loading
  - Remove stray debug `console.log` from `@tevm/unplugin` and stale debug scripts from `@tevm/viem` and `@tevm/ts-plugin`
  - Add CommonJS `require` export mapping to `@tevm/mcp` so `publint --strict` and `attw --pack` pass across ESM and CJS
  - Remove unused runtime and development dependencies across `@tevm/server`, `@tevm/http-client`, `@tevm/actions`, `@tevm/viem`, and `@tevm/cli`
  - Sync `tevm/jsr.json` exports with the native ZEVM facade surface and update package READMEs and descriptions

- 1d0e6ae: Optimize hot paths discovered by the new incremental package benchmark suite:
  - `@tevm/contract`: remove per-call JSON-RPC metadata cloning and `Object.defineProperty` overhead in contract read/write/event action creators and `withAddress` (up to 14.8x faster write action creation and 3.1x faster read/event creation).
  - `@tevm/server`: avoid repeated `Buffer.concat` allocations while buffering HTTP request bodies (6.9x faster on multi-chunk 64 KB payloads) and replace quadratic string slicing in IPC JSON-RPC frame extraction with an indexed scanner.
  - `@tevm/node`: cache the native ZEVM constructor and fast-path idle `ready()`, `request()`, `rpc`, and `close()` calls without unnecessary listener allocations.
  - `@tevm/base-bundler`: avoid redundant cache reads and fix concurrent cache-write races in `resolveModuleAsync` / `resolveModuleSync` (up to 2.6x faster warm cache resolution).
  - `@tevm/errors` & `@tevm/resolutions`: trim repeated formatting and path-resolution overhead on hot paths.

- 266283a: Count HTTP request bytes before UTF-8 decoding and preserve provider error messages and data through the viem adapter. Error diagnostics can now be serialized with bigint and circular values.
- 42a8f85: Graduate the tested release candidate to the stable tevm 1.0.0 release. Every published package in the linked group is versioned together so that `tevm` and the `@tevm/*` entry points documented in the migration guide all resolve to `1.0.0`.
- Updated dependencies [30e5e79]
- Updated dependencies [266283a]
- Updated dependencies [ca5650e]
- Updated dependencies [12f49fd]
- Updated dependencies [f3fee97]
- Updated dependencies [6401089]
- Updated dependencies [1785ae3]
- Updated dependencies [138aae1]
- Updated dependencies [72054ad]
- Updated dependencies [72054ad]
- Updated dependencies [72054ad]
- Updated dependencies [48b37fa]
- Updated dependencies [1d0e6ae]
- Updated dependencies [266283a]
- Updated dependencies [42a8f85]
- Updated dependencies [266283a]
- Updated dependencies [266283a]
  - @tevm/node@1.0.0-rc.154
  - @tevm/memory-client@1.0.0-rc.154
  - @tevm/errors@1.0.0-rc.154
  - @tevm/jsonrpc@1.0.0-rc.154

## 1.0.0-rc.153

### Minor Changes

- c8d1952: Added a Unix domain socket JSON-RPC server with newline-delimited framing and subscription notifications.
- c8d1952: Add an IPC (unix domain socket) JSON-RPC transport so viem's ipc() transport can connect to a tevm node.
- cc57c9f: Add a WebSocket JSON-RPC transport served on the same port as HTTP, with eth_subscribe and eth_unsubscribe wired so newHeads, logs and pending-transaction subscriptions push notifications to connected clients.

## 1.0.0-rc.151

### Patch Changes

- 2d9d44b: bumping potentially one last time before release
- 725f0ae: Bug fixes to lots of packages done with ai and no changeset
- Updated dependencies [2d9d44b]
- Updated dependencies [725f0ae]
  - @tevm/memory-client@1.0.0-rc.151
  - @tevm/utils@1.0.0-rc.151
  - @tevm/common@1.0.0-rc.151
  - @tevm/decorators@1.0.0-rc.151
  - @tevm/errors@1.0.0-rc.151
  - @tevm/jsonrpc@1.0.0-rc.151

## 1.0.0-next.148

### Patch Changes

- c337f69: Internal release
- Updated dependencies [826c7fa]
- Updated dependencies [9e0e1cd]
- Updated dependencies [c337f69]
  - @tevm/errors@1.0.0-next.148
  - @tevm/memory-client@1.0.0-next.148
  - @tevm/decorators@1.0.0-next.148
  - @tevm/jsonrpc@1.0.0-next.148
  - @tevm/common@1.0.0-next.148
  - @tevm/utils@1.0.0-next.148

## 1.0.0-next.147

### Patch Changes

- @tevm/decorators@1.0.0-next.147
- @tevm/memory-client@1.0.0-next.147

## 1.0.0-next.146

### Patch Changes

- c1a3cda: pnpm up --latest all packages
- Updated dependencies [c1a3cda]
  - @tevm/memory-client@1.0.0-next.146
  - @tevm/decorators@1.0.0-next.146
  - @tevm/jsonrpc@1.0.0-next.146
  - @tevm/common@1.0.0-next.146
  - @tevm/errors@1.0.0-next.146
  - @tevm/utils@1.0.0-next.146

## 1.0.0-next.145

### Patch Changes

- @tevm/decorators@1.0.0-next.145
- @tevm/memory-client@1.0.0-next.145

## 1.0.0-next.144

### Patch Changes

- @tevm/decorators@1.0.0-next.144
- @tevm/memory-client@1.0.0-next.144

## 1.0.0-next.143

### Patch Changes

- @tevm/decorators@1.0.0-next.143
- @tevm/memory-client@1.0.0-next.143

## 1.0.0-next.142

### Patch Changes

- 407646e: BUmp every package
- Updated dependencies [407646e]
  - @tevm/common@1.0.0-next.142
  - @tevm/decorators@1.0.0-next.142
  - @tevm/errors@1.0.0-next.142
  - @tevm/jsonrpc@1.0.0-next.142
  - @tevm/memory-client@1.0.0-next.142
  - @tevm/utils@1.0.0-next.142

## 1.0.0-next.141

### Patch Changes

- Updated dependencies [2e20a42]
  - @tevm/memory-client@1.0.0-next.141
  - @tevm/decorators@1.0.0-next.141

## 1.0.0-next.140

### Patch Changes

- Updated dependencies [3e2bead]
  - @tevm/memory-client@1.0.0-next.140
  - @tevm/decorators@1.0.0-next.140

## 1.0.0-next.139

### Patch Changes

- @tevm/memory-client@1.0.0-next.139
- @tevm/decorators@1.0.0-next.139

## 1.0.0-next.134

### Patch Changes

- @tevm/memory-client@1.0.0-next.134
- @tevm/decorators@1.0.0-next.134

## 1.0.0-next.133

### Patch Changes

- @tevm/decorators@1.0.0-next.133
- @tevm/memory-client@1.0.0-next.133

## 1.0.0-next.132

### Patch Changes

- Updated dependencies [bda9ff4]
- Updated dependencies [5c1da73]
- Updated dependencies [7ceb0c5]
  - @tevm/memory-client@1.0.0-next.132
  - @tevm/decorators@1.0.0-next.132
  - @tevm/common@1.0.0-next.132

## 1.0.0-next.131

### Patch Changes

- e91acbc: Improved docs testcoverage and jsdoc of all packages
- Updated dependencies [e91acbc]
  - @tevm/common@1.0.0-next.131
  - @tevm/errors@1.0.0-next.131
  - @tevm/utils@1.0.0-next.131
  - @tevm/decorators@1.0.0-next.131
  - @tevm/jsonrpc@1.0.0-next.131
  - @tevm/memory-client@1.0.0-next.131

## 1.0.0-next.130

### Patch Changes

- Updated dependencies [e962176]
  - @tevm/memory-client@1.0.0-next.130
  - @tevm/decorators@1.0.0-next.130

## 1.0.0-next.129

### Patch Changes

- Updated dependencies [edbfc70]
  - @tevm/memory-client@1.0.0-next.129
  - @tevm/decorators@1.0.0-next.129

## 1.0.0-next.128

### Patch Changes

- bc0c4a1: Rerelease packages
- Updated dependencies [bc0c4a1]
  - @tevm/common@1.0.0-next.128
  - @tevm/decorators@1.0.0-next.128
  - @tevm/errors@1.0.0-next.128
  - @tevm/jsonrpc@1.0.0-next.128
  - @tevm/memory-client@1.0.0-next.128
  - @tevm/utils@1.0.0-next.128

## 1.0.0-next.127

### Patch Changes

- @tevm/decorators@1.0.0-next.127
- @tevm/memory-client@1.0.0-next.127

## 1.0.0-next.126

### Patch Changes

- Updated dependencies [b99de65]
  - @tevm/memory-client@1.0.0-next.126
  - @tevm/decorators@1.0.0-next.126

## 1.0.0-next.125

### Patch Changes

- @tevm/decorators@1.0.0-next.125
- @tevm/memory-client@1.0.0-next.125

## 1.0.0-next.124

### Patch Changes

- @tevm/decorators@1.0.0-next.124
- @tevm/memory-client@1.0.0-next.124

## 1.0.0-next.123

### Patch Changes

- @tevm/decorators@1.0.0-next.123
- @tevm/memory-client@1.0.0-next.123

## 1.0.0-next.122

### Patch Changes

- @tevm/decorators@1.0.0-next.122
- @tevm/memory-client@1.0.0-next.122

## 1.0.0-next.121

### Patch Changes

- @tevm/decorators@1.0.0-next.121
- @tevm/memory-client@1.0.0-next.121

## 1.0.0-next.120

### Patch Changes

- @tevm/memory-client@1.0.0-next.120
- @tevm/decorators@1.0.0-next.120

## 1.0.0-next.119

### Patch Changes

- @tevm/decorators@1.0.0-next.119
- @tevm/memory-client@1.0.0-next.119

## 1.0.0-next.118

### Patch Changes

- bfba3e7: Updated every dependency in entire tevm monorepo to latest
- Updated dependencies [bfba3e7]
  - @tevm/memory-client@1.0.0-next.118
  - @tevm/jsonrpc@1.0.0-next.118
  - @tevm/errors@1.0.0-next.118
  - @tevm/utils@1.0.0-next.118
  - @tevm/common@1.0.0-next.118
  - @tevm/decorators@1.0.0-next.118

## 1.0.0-next.117

### Patch Changes

- b53712d: Fixed typo in package.json that eliminated tevm ability to treeshake
- Updated dependencies [ec30a0e]
- Updated dependencies [b53712d]
- Updated dependencies [23bb9d3]
  - @tevm/errors@1.0.0-next.117
  - @tevm/memory-client@1.0.0-next.117
  - @tevm/decorators@1.0.0-next.117
  - @tevm/jsonrpc@1.0.0-next.117
  - @tevm/common@1.0.0-next.117
  - @tevm/utils@1.0.0-next.117

## 1.0.0-next.116

### Patch Changes

- Updated dependencies [1879fe0]
  - @tevm/common@1.0.0-next.116
  - @tevm/memory-client@1.0.0-next.116
  - @tevm/decorators@1.0.0-next.116

## 1.0.0-next.115

### Patch Changes

- Updated dependencies [144fc64]
- Updated dependencies [144fc64]
- Updated dependencies [144fc64]
- Updated dependencies [144fc64]
  - @tevm/common@1.0.0-next.115
  - @tevm/memory-client@1.0.0-next.115
  - @tevm/decorators@1.0.0-next.115

## 1.0.0-next.113

### Patch Changes

- @tevm/decorators@1.0.0-next.113
- @tevm/memory-client@1.0.0-next.113

## 1.0.0-next.112

### Patch Changes

- @tevm/decorators@1.0.0-next.112
- @tevm/memory-client@1.0.0-next.112

## 1.0.0-next.111

### Patch Changes

- @tevm/decorators@1.0.0-next.111
- @tevm/memory-client@1.0.0-next.111

## 1.0.0-next.110

### Patch Changes

- @tevm/decorators@1.0.0-next.110
- @tevm/memory-client@1.0.0-next.110

## 1.0.0-next.109

### Patch Changes

- 4c9746e: Upgrade all dependencies to latest
- Updated dependencies [da74460]
- Updated dependencies [4c9746e]
  - @tevm/common@1.0.0-next.109
  - @tevm/memory-client@1.0.0-next.109
  - @tevm/decorators@1.0.0-next.109
  - @tevm/jsonrpc@1.0.0-next.109
  - @tevm/errors@1.0.0-next.109
  - @tevm/utils@1.0.0-next.109

## 1.0.0-next.108

### Patch Changes

- @tevm/memory-client@1.0.0-next.108
- @tevm/decorators@1.0.0-next.108

## 2.0.0-next.107

### Patch Changes

- Updated dependencies [[`4ff712a`](https://github.com/evmts/tevm-monorepo/commit/4ff712af924afdb32462aa45c10530352ae89c29)]:
  - @tevm/utils@2.0.0-next.107
  - @tevm/decorators@2.0.0-next.107
  - @tevm/memory-client@2.0.0-next.107
  - @tevm/common@2.0.0-next.107

## 2.0.0-next.106

### Minor Changes

- [#1358](https://github.com/evmts/tevm-monorepo/pull/1358) [`9a5cf70`](https://github.com/evmts/tevm-monorepo/commit/9a5cf70d282a034e4cf488ccaad33ac5dad98720) Thanks [@roninjin10](https://github.com/roninjin10)! - Added npx tevm-server command

## 2.0.0-next.105

### Minor Changes

- [#1370](https://github.com/evmts/tevm-monorepo/pull/1370) [`1dcfd69`](https://github.com/evmts/tevm-monorepo/commit/1dcfd6944f77493a00daa0d64590c2b0c0983a0f) Thanks [@roninjin10](https://github.com/roninjin10)! - Renamed tevm/base-client to tevm/node

### Patch Changes

- Updated dependencies [[`1dcfd69`](https://github.com/evmts/tevm-monorepo/commit/1dcfd6944f77493a00daa0d64590c2b0c0983a0f)]:
  - @tevm/memory-client@2.0.0-next.105
  - @tevm/decorators@2.0.0-next.105
  - @tevm/common@2.0.0-next.105
  - @tevm/errors@2.0.0-next.105
  - @tevm/utils@2.0.0-next.105

## 2.0.0-next.103

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@2.0.0-next.103
  - @tevm/decorators@2.0.0-next.103

## 2.0.0-next.102

### Patch Changes

- Updated dependencies []:
  - @tevm/decorators@2.0.0-next.102
  - @tevm/memory-client@2.0.0-next.102

## 2.0.0-next.101

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@2.0.0-next.101
  - @tevm/decorators@2.0.0-next.101

## 1.1.0-next.100

### Patch Changes

- [#1322](https://github.com/evmts/tevm-monorepo/pull/1322) [`6407be7`](https://github.com/evmts/tevm-monorepo/commit/6407be7736c996aa8939a0ec5ee13c3d3c34f1e5) Thanks [@roninjin10](https://github.com/roninjin10)! - Migrated to vitest for better coverage reporting

- Updated dependencies [[`6407be7`](https://github.com/evmts/tevm-monorepo/commit/6407be7736c996aa8939a0ec5ee13c3d3c34f1e5)]:
  - @tevm/memory-client@1.1.0-next.100
  - @tevm/decorators@1.1.0-next.100
  - @tevm/jsonrpc@1.1.0-next.100
  - @tevm/common@1.1.0-next.100
  - @tevm/errors@1.1.0-next.100
  - @tevm/utils@1.1.0-next.100

## 1.1.0-next.99

### Patch Changes

- Updated dependencies []:
  - @tevm/decorators@1.1.0-next.99
  - @tevm/memory-client@1.1.0-next.99

## 1.1.0-next.98

### Patch Changes

- Updated dependencies []:
  - @tevm/decorators@1.1.0-next.98
  - @tevm/memory-client@1.1.0-next.98

## 1.1.0-next.97

### Patch Changes

- Updated dependencies [[`277ed48`](https://github.com/evmts/tevm-monorepo/commit/277ed48697e1e094af5ee8bed0955c823123570e), [`e19fc84`](https://github.com/evmts/tevm-monorepo/commit/e19fc84037a72a7c2bc0dd60f6a8841a28a5f99e)]:
  - @tevm/utils@1.1.0-next.97
  - @tevm/common@1.1.0-next.97
  - @tevm/decorators@1.1.0-next.97
  - @tevm/memory-client@1.1.0-next.97

## 1.1.0-next.96

### Patch Changes

- [#1301](https://github.com/evmts/tevm-monorepo/pull/1301) [`59268b2`](https://github.com/evmts/tevm-monorepo/commit/59268b2e00423ba8f9ddf6fa89ea0070ae1023a6) Thanks [@roninjin10](https://github.com/roninjin10)! - Added sideEffect: false to package.json for better tree shaking support

- Updated dependencies [[`59268b2`](https://github.com/evmts/tevm-monorepo/commit/59268b2e00423ba8f9ddf6fa89ea0070ae1023a6)]:
  - @tevm/memory-client@1.1.0-next.96
  - @tevm/decorators@1.1.0-next.96
  - @tevm/jsonrpc@1.1.0-next.96
  - @tevm/common@1.1.0-next.96
  - @tevm/errors@1.1.0-next.96
  - @tevm/utils@1.1.0-next.96

## 1.1.0-next.95

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@1.1.0-next.95
  - @tevm/decorators@1.1.0-next.95

## 1.1.0-next.94

### Patch Changes

- [#1295](https://github.com/evmts/tevm-monorepo/pull/1295) [`112ee87`](https://github.com/evmts/tevm-monorepo/commit/112ee8727dbbe9c35c4c7b39a6e899e612b47a77) Thanks [@roninjin10](https://github.com/roninjin10)! - Made tevmServer accept both tree shakable client and regular client. It should also accept BaseClient

- Updated dependencies []:
  - @tevm/memory-client@1.1.0-next.94
  - @tevm/decorators@1.1.0-next.94

## 1.1.0-next.93

### Patch Changes

- [#1291](https://github.com/evmts/tevm-monorepo/pull/1291) [`dc5bc99`](https://github.com/evmts/tevm-monorepo/commit/dc5bc99d5d309ad04615f9542b9543804e590f00) Thanks [@roninjin10](https://github.com/roninjin10)! - Internal refactor to server package. Error handling may be changed and test coverage 100%

## 1.1.0-next.92

### Patch Changes

- Updated dependencies [[`7af1917`](https://github.com/evmts/tevm-monorepo/commit/7af1917c2cedfed22f62f3e6edf3e6e15a8b7ac8), [`254a16a`](https://github.com/evmts/tevm-monorepo/commit/254a16aad38e4017c7621028aa405504d2e38029)]:
  - @tevm/utils@1.1.0-next.92
  - @tevm/memory-client@1.1.0-next.92
  - @tevm/common@1.1.0-next.92
  - @tevm/decorators@1.1.0-next.92

## 1.1.0-next.91

### Patch Changes

- Updated dependencies [[`7216932`](https://github.com/evmts/tevm-monorepo/commit/72169323bb89aba7165fcbedae7d024c71664333)]:
  - @tevm/utils@1.1.0-next.91
  - @tevm/common@1.1.0-next.91
  - @tevm/decorators@1.1.0-next.91
  - @tevm/memory-client@1.1.0-next.91

## 1.1.0-next.90

### Patch Changes

- Updated dependencies []:
  - @tevm/decorators@1.1.0-next.90
  - @tevm/memory-client@1.1.0-next.90

## 1.1.0-next.88

### Patch Changes

- Updated dependencies [[`e6f57e8`](https://github.com/evmts/tevm-monorepo/commit/e6f57e8ec4765b0520c850cff92370de50b1cc47), [`0136b52`](https://github.com/evmts/tevm-monorepo/commit/0136b528fade3f557406ee52d24be35cfc2a752c), [`c91776e`](https://github.com/evmts/tevm-monorepo/commit/c91776e12e72b31f8c05f936f6969b3c8c67ba60)]:
  - @tevm/utils@1.1.0-next.88
  - @tevm/memory-client@1.1.0-next.88
  - @tevm/decorators@1.1.0-next.88
  - @tevm/common@1.1.0-next.88

## 2.0.0-next.87

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@2.0.0-next.87

## 2.0.0-next.86

### Patch Changes

- [#1240](https://github.com/evmts/tevm-monorepo/pull/1240) [`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8) Thanks [@roninjin10](https://github.com/roninjin10)! - Bumped sub dep up

- Updated dependencies [[`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8), [`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8)]:
  - @tevm/memory-client@2.0.0-next.86
  - @tevm/jsonrpc@2.0.0-next.86
  - @tevm/errors@2.0.0-next.86
  - @tevm/utils@2.0.0-next.86

## 2.0.0-next.85

### Patch Changes

- Updated dependencies [[`8de7d8c`](https://github.com/evmts/tevm-monorepo/commit/8de7d8cab488c61b8c91c62cabb7a428c70beeb1)]:
  - @tevm/memory-client@2.0.0-next.85

## 2.0.0-next.84

### Patch Changes

- [#1232](https://github.com/evmts/tevm-monorepo/pull/1232) [`a170f0f`](https://github.com/evmts/tevm-monorepo/commit/a170f0f05a624f70cadea95f4fbaf11c00d5cadd) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed issues with error handling and added unit testing

- Updated dependencies [[`a170f0f`](https://github.com/evmts/tevm-monorepo/commit/a170f0f05a624f70cadea95f4fbaf11c00d5cadd), [`6595da4`](https://github.com/evmts/tevm-monorepo/commit/6595da4f4db76565057113baebce8e93e1a516f4), [`a170f0f`](https://github.com/evmts/tevm-monorepo/commit/a170f0f05a624f70cadea95f4fbaf11c00d5cadd)]:
  - @tevm/errors@2.0.0-next.84
  - @tevm/memory-client@2.0.0-next.84
  - @tevm/jsonrpc@2.0.0-next.84
  - @tevm/utils@2.0.0-next.84

## 2.0.0-next.83

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@2.0.0-next.83

## 2.0.0-next.80

### Patch Changes

- [#1221](https://github.com/evmts/tevm-monorepo/pull/1221) [`b0b63d2`](https://github.com/evmts/tevm-monorepo/commit/b0b63d22076f35d76898ab1094ece9668ceef95d) Thanks [@roninjin10](https://github.com/roninjin10)! - Bump bundler

- Updated dependencies [[`b0b63d2`](https://github.com/evmts/tevm-monorepo/commit/b0b63d22076f35d76898ab1094ece9668ceef95d)]:
  - @tevm/errors@2.0.0-next.80
  - @tevm/jsonrpc@2.0.0-next.80
  - @tevm/memory-client@2.0.0-next.80
  - @tevm/utils@2.0.0-next.80

## 2.0.0-next.79

### Minor Changes

- [#1210](https://github.com/evmts/tevm-monorepo/pull/1210) [`f2d4ac4`](https://github.com/evmts/tevm-monorepo/commit/f2d4ac43dab0c5affe994985851639438cb05911) Thanks [@roninjin10](https://github.com/roninjin10)! - Add compatability for viem code property

### Patch Changes

- [#1211](https://github.com/evmts/tevm-monorepo/pull/1211) [`f51ef40`](https://github.com/evmts/tevm-monorepo/commit/f51ef4007f53b2ca6d4ebff770104d9e9f462ea3) Thanks [@roninjin10](https://github.com/roninjin10)! - Update all packages for new tevm contract changes"

- [#1219](https://github.com/evmts/tevm-monorepo/pull/1219) [`a8070b7`](https://github.com/evmts/tevm-monorepo/commit/a8070b769da6695d5e27569809f8ac86866b081d) Thanks [@roninjin10](https://github.com/roninjin10)! - Making sure every package releases

- [#1213](https://github.com/evmts/tevm-monorepo/pull/1213) [`84a6d9c`](https://github.com/evmts/tevm-monorepo/commit/84a6d9caae5e72246933d72e8721d466b238cf81) Thanks [@roninjin10](https://github.com/roninjin10)! - Upgraded all dependencies except effect to latest

- Updated dependencies [[`f51ef40`](https://github.com/evmts/tevm-monorepo/commit/f51ef4007f53b2ca6d4ebff770104d9e9f462ea3), [`a8070b7`](https://github.com/evmts/tevm-monorepo/commit/a8070b769da6695d5e27569809f8ac86866b081d), [`f2d4ac4`](https://github.com/evmts/tevm-monorepo/commit/f2d4ac43dab0c5affe994985851639438cb05911), [`84a6d9c`](https://github.com/evmts/tevm-monorepo/commit/84a6d9caae5e72246933d72e8721d466b238cf81)]:
  - @tevm/memory-client@2.0.0-next.79
  - @tevm/jsonrpc@2.0.0-next.79
  - @tevm/errors@2.0.0-next.79
  - @tevm/utils@2.0.0-next.79

## 1.1.0-next.78

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@1.1.0-next.78

## 1.1.0-next.77

### Patch Changes

- [#1200](https://github.com/evmts/tevm-monorepo/pull/1200) [`398daa0`](https://github.com/evmts/tevm-monorepo/commit/398daa059ed1c4373200da1a114ef07d156b207d) Thanks [@roninjin10](https://github.com/roninjin10)! - Rerelease tevm packages

- Updated dependencies [[`398daa0`](https://github.com/evmts/tevm-monorepo/commit/398daa059ed1c4373200da1a114ef07d156b207d)]:
  - @tevm/errors@1.1.0-next.77
  - @tevm/jsonrpc@1.1.0-next.77
  - @tevm/memory-client@1.1.0-next.77
  - @tevm/utils@1.1.0-next.77

## 1.1.0-next.76

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@1.1.0-next.76

## 1.1.0-next.75

### Patch Changes

- [#1193](https://github.com/evmts/tevm-monorepo/pull/1193) [`db7bfc7`](https://github.com/evmts/tevm-monorepo/commit/db7bfc7bac341e29e2df20569347eb019e2d37a7) Thanks [@roninjin10](https://github.com/roninjin10)! - Updated server, utils and trie packages. Update readmes. Update jsdoc. Update error handling. Fix corner case bugs found. Add test coverage

- Updated dependencies [[`db7bfc7`](https://github.com/evmts/tevm-monorepo/commit/db7bfc7bac341e29e2df20569347eb019e2d37a7)]:
  - @tevm/errors@1.1.0-next.75
  - @tevm/utils@1.1.0-next.75
  - @tevm/memory-client@1.1.0-next.75

## 1.1.0-next.74

### Minor Changes

- [#1186](https://github.com/evmts/tevm-monorepo/pull/1186) [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a) Thanks [@roninjin10](https://github.com/roninjin10)! - Implemented new typesafe error system based on viem errors and the JSON-RPC spec for error codes. All errors come with a typesafe `name` property along with link to docs about the error. They also have a `code` property that maps to ethereum JSON-RPC error codes. All concrete errors are implemented in the `@tevm/errors` package. Each function will then export a union error type of all the errors it and it's sub-functions can throw.

### Patch Changes

- [#1186](https://github.com/evmts/tevm-monorepo/pull/1186) [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a) Thanks [@roninjin10](https://github.com/roninjin10)! - Moved files around to colocate code better. Some packages are disappearing
  - Tevm/Zod is now part of Tevm/actions
  - Tevm/actions-types moved to Tevm/actions
  - Tevm/procedures-types moved to Tevm/procedures

- Updated dependencies [[`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a), [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a), [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a)]:
  - @tevm/jsonrpc@1.1.0-next.74
  - @tevm/errors@1.1.0-next.74
  - @tevm/utils@1.1.0-next.74
  - @tevm/memory-client@1.1.0-next.74

## 1.1.0-next.73

### Patch Changes

- Updated dependencies []:
  - @tevm/memory-client@1.1.0-next.73

## 1.1.0-next.72

### Minor Changes

- [`4094ead`](https://github.com/evmts/tevm-monorepo/commit/4094eadc105790d4e4046187772a8cdbf28c0ef9) - Fix changesets

### Patch Changes

- [#1177](https://github.com/evmts/tevm-monorepo/pull/1177) [`3a06dbd`](https://github.com/evmts/tevm-monorepo/commit/3a06dbd3892dff10436741a03364d37b763f3c32) Thanks [@roninjin10](https://github.com/roninjin10)! - Upgraded all dependencies to latest

- Updated dependencies [[`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`719e083`](https://github.com/evmts/tevm-monorepo/commit/719e0837fe56e61cb7c9b19152a943e664a4ebf5), [`3a06dbd`](https://github.com/evmts/tevm-monorepo/commit/3a06dbd3892dff10436741a03364d37b763f3c32), [`4094ead`](https://github.com/evmts/tevm-monorepo/commit/4094eadc105790d4e4046187772a8cdbf28c0ef9), [`719e083`](https://github.com/evmts/tevm-monorepo/commit/719e0837fe56e61cb7c9b19152a943e664a4ebf5), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa)]:
  - @tevm/utils@1.1.0-next.72
  - @tevm/memory-client@1.1.0-next.72
  - @tevm/jsonrpc@1.1.0-next.72
  - @tevm/zod@1.1.0-next.72
  - @tevm/errors@1.1.0-next.72

## 1.1.0-next.71

### Patch Changes

- Updated dependencies [[`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480)]:
  - @tevm/memory-client@1.1.0-next.71

## 1.1.0-next.70

### Patch Changes

- [#1170](https://github.com/evmts/tevm-monorepo/pull/1170) [`ee1a52d`](https://github.com/evmts/tevm-monorepo/commit/ee1a52d0be3e91b1b9667226cc32d54d87221113) Thanks [@roninjin10](https://github.com/roninjin10)! - Moved viem to a peer dependency

- Updated dependencies [[`60f3276`](https://github.com/evmts/tevm-monorepo/commit/60f3276a241935b4756f4adf2531d5fabce520a8), [`ee1a52d`](https://github.com/evmts/tevm-monorepo/commit/ee1a52d0be3e91b1b9667226cc32d54d87221113)]:
  - @tevm/memory-client@1.1.0-next.70
  - @tevm/jsonrpc@1.1.0-next.70
  - @tevm/utils@1.1.0-next.70
  - @tevm/zod@1.1.0-next.70

## 1.1.0-next.69

### Patch Changes

- [#1163](https://github.com/evmts/tevm-monorepo/pull/1163) [`eb80103`](https://github.com/evmts/tevm-monorepo/commit/eb80103442991a0bbe8342f1e237cb52b1a8cc9e) Thanks [@roninjin10](https://github.com/roninjin10)! - Fix bad publish

- Updated dependencies [[`eb80103`](https://github.com/evmts/tevm-monorepo/commit/eb80103442991a0bbe8342f1e237cb52b1a8cc9e)]:
  - @tevm/errors@1.1.0-next.69
  - @tevm/utils@1.1.0-next.69
  - @tevm/zod@1.1.0-next.69

## 1.1.0-next.60

### Patch Changes

- [#1127](https://github.com/evmts/tevm-monorepo/pull/1127) [`1314a07`](https://github.com/evmts/tevm-monorepo/commit/1314a0770007dd3aa8a4762ddbec62ac60c1dfb6) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bad release from lack of changeset

- Updated dependencies [[`1314a07`](https://github.com/evmts/tevm-monorepo/commit/1314a0770007dd3aa8a4762ddbec62ac60c1dfb6)]:
  - @tevm/errors@1.1.0-next.60
  - @tevm/utils@1.1.0-next.60
  - @tevm/zod@1.1.0-next.60

## 1.1.0-next.52

### Patch Changes

- [#1088](https://github.com/evmts/tevm-monorepo/pull/1088) [`65e4089`](https://github.com/evmts/tevm-monorepo/commit/65e40891fca12fc7fde5d1e177527cd70b28cb1f) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug with failing to include changeset for tx package. Bumping every package just to be safe

- Updated dependencies [[`65e4089`](https://github.com/evmts/tevm-monorepo/commit/65e40891fca12fc7fde5d1e177527cd70b28cb1f)]:
  - @tevm/errors@1.1.0-next.52
  - @tevm/utils@1.1.0-next.52
  - @tevm/zod@1.1.0-next.52

## 1.1.0-next.47

### Patch Changes

- [#1064](https://github.com/evmts/tevm-monorepo/pull/1064) [`85d9143`](https://github.com/evmts/tevm-monorepo/commit/85d9143262396416a5d94b527f7bd3148ab51069) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed test-utils package being mistakedly private

- Updated dependencies [[`85d9143`](https://github.com/evmts/tevm-monorepo/commit/85d9143262396416a5d94b527f7bd3148ab51069)]:
  - @tevm/errors@1.1.0-next.47
  - @tevm/utils@1.1.0-next.47
  - @tevm/zod@1.1.0-next.47

## 1.1.0-next.45

### Patch Changes

- [#1002](https://github.com/evmts/tevm-monorepo/pull/1002) [`95ecf92`](https://github.com/evmts/tevm-monorepo/commit/95ecf927b4c93aff6007887c0d72579ebe50d423) Thanks [@roninjin10](https://github.com/roninjin10)! - Updated all of tevm to latest version of Ethereumjs. This update adds support for 4844, fixes major bugs in tevm regarding browser compatibility, and an issue that was causing tevm to crash in Next.js app router.

- [#985](https://github.com/evmts/tevm-monorepo/pull/985) [`07a10a3`](https://github.com/evmts/tevm-monorepo/commit/07a10a3eeef7a417d43a492668da1bf35db0e921) Thanks [@roninjin10](https://github.com/roninjin10)! - Upgraded all deps to latest version

- Updated dependencies [[`46311bb`](https://github.com/evmts/tevm-monorepo/commit/46311bbff7f9de5acc2fa48fafad4ea2ddc60948), [`2a00b2f`](https://github.com/evmts/tevm-monorepo/commit/2a00b2fe10171aaa0607aed66c29d8df8c3437c8), [`46311bb`](https://github.com/evmts/tevm-monorepo/commit/46311bbff7f9de5acc2fa48fafad4ea2ddc60948), [`cd536c2`](https://github.com/evmts/tevm-monorepo/commit/cd536c269b6a1590a0e25e1fe89865dc1464852a), [`95ecf92`](https://github.com/evmts/tevm-monorepo/commit/95ecf927b4c93aff6007887c0d72579ebe50d423), [`46311bb`](https://github.com/evmts/tevm-monorepo/commit/46311bbff7f9de5acc2fa48fafad4ea2ddc60948), [`07a10a3`](https://github.com/evmts/tevm-monorepo/commit/07a10a3eeef7a417d43a492668da1bf35db0e921)]:
  - @tevm/zod@1.1.0-next.45
  - @tevm/errors@1.1.0-next.45
  - @tevm/utils@1.1.0-next.45

## 1.0.0-next.44

### Patch Changes

- [#983](https://github.com/evmts/tevm-monorepo/pull/983) [`5aff45bd3023ac87d562f9e9004e11af157882e6`](https://github.com/evmts/tevm-monorepo/commit/5aff45bd3023ac87d562f9e9004e11af157882e6) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug with dep that shouldn't be a dev dep

## 1.0.0-next.40

### Patch Changes

- [#962](https://github.com/evmts/tevm-monorepo/pull/962) [`64c3c6dd09c236c516b117a506380028c3154c4a`](https://github.com/evmts/tevm-monorepo/commit/64c3c6dd09c236c516b117a506380028c3154c4a) Thanks [@roninjin10](https://github.com/roninjin10)! - Added docs for all packages to https://tevm.sh

- Updated dependencies [[`64c3c6dd09c236c516b117a506380028c3154c4a`](https://github.com/evmts/tevm-monorepo/commit/64c3c6dd09c236c516b117a506380028c3154c4a)]:
  - @tevm/utils@1.0.0-next.40
  - @tevm/zod@1.0.0-next.40

## 1.0.0-next.39

### Minor Changes

- [#943](https://github.com/evmts/tevm-monorepo/pull/943) [`fd87149043176fb085cd2b162531c1692c46eb8f`](https://github.com/evmts/tevm-monorepo/commit/fd87149043176fb085cd2b162531c1692c46eb8f) Thanks [@roninjin10](https://github.com/roninjin10)! - Added new @tevm/utils package @tevm/decorators package and @tevm/base-client package. The @tevm/utils package has utils used throughout all of tevm. @tevm/base-client has a base client that can be decorated with actions like a viem client. The @tevm/decorators has decorators that can be added to @tevm/base

### Patch Changes

- Updated dependencies [[`fd87149043176fb085cd2b162531c1692c46eb8f`](https://github.com/evmts/tevm-monorepo/commit/fd87149043176fb085cd2b162531c1692c46eb8f)]:
  - @tevm/utils@1.0.0-next.39
  - @tevm/zod@1.0.0-next.39

## 1.0.0-next.33

### Patch Changes

- Updated dependencies [[`64db695b4bf00b1e06909b960e9a498e520f1d73`](https://github.com/evmts/tevm-monorepo/commit/64db695b4bf00b1e06909b960e9a498e520f1d73)]:
  - @tevm/zod@1.0.0-next.33

## 1.0.0-next.32

### Patch Changes

- [#817](https://github.com/evmts/tevm-monorepo/pull/817) [`0ea92a4a50e5daa90a26a5b168a0b75926103360`](https://github.com/evmts/tevm-monorepo/commit/0ea92a4a50e5daa90a26a5b168a0b75926103360) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug where some supported methods such as eth_signTransaction were falsely being filtered as unsupported methods by some tevm clients

- Updated dependencies []:
  - @tevm/zod@1.0.0-next.31

## 1.0.0-next.31

### Patch Changes

- Updated dependencies [[`ea49d992970dada46c66a590109b31a7119cc426`](https://github.com/evmts/tevm-monorepo/commit/ea49d992970dada46c66a590109b31a7119cc426)]:
  - @tevm/zod@1.0.0-next.31

## 1.0.0-next.28

### Patch Changes

- [#913](https://github.com/evmts/tevm-monorepo/pull/913) [`06268ffeebaec950d1606732c4eb6fd5f9bb77d5`](https://github.com/evmts/tevm-monorepo/commit/06268ffeebaec950d1606732c4eb6fd5f9bb77d5) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug with packages linking to older versions of tevm

- Updated dependencies [[`06268ffeebaec950d1606732c4eb6fd5f9bb77d5`](https://github.com/evmts/tevm-monorepo/commit/06268ffeebaec950d1606732c4eb6fd5f9bb77d5)]:
  - @tevm/zod@1.0.0-next.28

## 1.0.0-next.25

### Patch Changes

- Updated dependencies [[`2bd52ba53367bd0ee5280aab21f9308fd0368116`](https://github.com/evmts/tevm-monorepo/commit/2bd52ba53367bd0ee5280aab21f9308fd0368116)]:
  - @tevm/zod@1.0.0-next.25

## 1.0.0-next.24

### Patch Changes

- Updated dependencies [[`47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d`](https://github.com/evmts/tevm-monorepo/commit/47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d)]:
  - @tevm/zod@1.0.0-next.24

## 1.0.0-next.23

### Minor Changes

- [#844](https://github.com/evmts/tevm-monorepo/pull/844) [`f857279f82aed79be8785fc02b5871fd52659b85`](https://github.com/evmts/tevm-monorepo/commit/f857279f82aed79be8785fc02b5871fd52659b85) Thanks [@roninjin10](https://github.com/roninjin10)! - Added Next.js and Express handlers to @tevm/server

### Patch Changes

- [#862](https://github.com/evmts/tevm-monorepo/pull/862) [`f217fa4dc2f730cc109940ef36872229ae9f26d3`](https://github.com/evmts/tevm-monorepo/commit/f217fa4dc2f730cc109940ef36872229ae9f26d3) Thanks [@roninjin10](https://github.com/roninjin10)! - - Renamed MemoryTevm MemoryClient
  - Renamed TevmClient HttpClient
  - Replaced @tevm/actions-types package with @tevm/actions-types, @tevm/client-types, and @tevm/procedures-types packages
  - Moved errors to @tevm/errors
  - Moved bundler packages out of tevm and to @tevm/bundler package
  - Minimized packages exposed in tevm package
  - Fixed bug with missing types exports
- Updated dependencies [[`f217fa4dc2f730cc109940ef36872229ae9f26d3`](https://github.com/evmts/tevm-monorepo/commit/f217fa4dc2f730cc109940ef36872229ae9f26d3), [`f2707baa92220f7848912037638ebad125dee539`](https://github.com/evmts/tevm-monorepo/commit/f2707baa92220f7848912037638ebad125dee539)]:
  - @tevm/zod@1.0.0-next.23

## 1.0.0-next.22

### Patch Changes

- [#809](https://github.com/evmts/tevm-monorepo/pull/809) [`0efe3b03`](https://github.com/evmts/tevm-monorepo/commit/0efe3b03142b7e0fcb069230fe444b9b4eb0bd17) Thanks [@roninjin10](https://github.com/roninjin10)! - Added jsdoc to createHttpHandler

- Updated dependencies [[`3b4a347d`](https://github.com/evmts/tevm-monorepo/commit/3b4a347da4c0086b22a276b31442d5b22855a2ba), [`d514d111`](https://github.com/evmts/tevm-monorepo/commit/d514d111ff6b479fbbac07083477d59d70de1290), [`aec294ba`](https://github.com/evmts/tevm-monorepo/commit/aec294ba6a3f4fc7bade3ac2286a6bf317b2112c)]:
  - @tevm/zod@1.0.0-next.22

## 1.0.0-next.21

### Patch Changes

- [#796](https://github.com/evmts/tevm-monorepo/pull/796) [`80282898`](https://github.com/evmts/tevm-monorepo/commit/802828983746ca17361f48d71b673b152b458afa) Thanks [@roninjin10](https://github.com/roninjin10)! - Added @tevm/server package. This lightweight package creates an HTTP handler from an Ethereumjs vm instance to implement the Tevm API as specified in the @tevm/api package. The server does not yet support web sockets.

- Updated dependencies [[`cc24672a`](https://github.com/evmts/tevm-monorepo/commit/cc24672a0becdf8c555a83ed8e71ebb61e4fd02f), [`80282898`](https://github.com/evmts/tevm-monorepo/commit/802828983746ca17361f48d71b673b152b458afa), [`80282898`](https://github.com/evmts/tevm-monorepo/commit/802828983746ca17361f48d71b673b152b458afa), [`80282898`](https://github.com/evmts/tevm-monorepo/commit/802828983746ca17361f48d71b673b152b458afa)]:
  - @tevm/jsonrpc@1.0.0-next.21
  - @tevm/procedures@1.0.0-next.21
  - @tevm/zod@1.0.0-next.21
