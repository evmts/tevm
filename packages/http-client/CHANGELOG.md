# @tevm/client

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
  - @tevm/memory-client@2.0.0
  - @tevm/viem@2.0.0

## 1.0.0-rc.156

### Patch Changes

- Updated dependencies
  - @tevm/memory-client@1.0.0-rc.156
  - @tevm/viem@1.0.0-rc.156

## 1.0.0-rc.155

### Patch Changes

- @tevm/viem@1.0.0-rc.155
- @tevm/memory-client@1.0.0-rc.155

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

- 42a8f85: Graduate the tested release candidate to the stable tevm 1.0.0 release. Every published package in the linked group is versioned together so that `tevm` and the `@tevm/*` entry points documented in the migration guide all resolve to `1.0.0`.
- Updated dependencies [30e5e79]
- Updated dependencies [f3fee97]
- Updated dependencies [6401089]
- Updated dependencies [138aae1]
- Updated dependencies [48b37fa]
- Updated dependencies [42a8f85]
  - @tevm/memory-client@1.0.0-rc.154
  - @tevm/viem@1.0.0-rc.154

## 1.0.0-rc.151

### Patch Changes

- 2d9d44b: bumping potentially one last time before release
- 725f0ae: Bug fixes to lots of packages done with ai and no changeset
- Updated dependencies [2d9d44b]
- Updated dependencies [725f0ae]
  - @tevm/memory-client@1.0.0-rc.151
  - @tevm/utils@1.0.0-rc.151
  - @tevm/viem@1.0.0-rc.151
  - @tevm/address@1.0.0-rc.151
  - @tevm/contract@1.0.0-rc.151

## 1.0.0-next.148

### Patch Changes

- c337f69: Internal release
- Updated dependencies [826c7fa]
- Updated dependencies [c337f69]
  - @tevm/contract@1.0.0-next.148
  - @tevm/memory-client@1.0.0-next.148
  - @tevm/address@1.0.0-next.148
  - @tevm/viem@1.0.0-next.148
  - @tevm/utils@1.0.0-next.148

## 1.0.0-next.147

### Patch Changes

- @tevm/viem@1.0.0-next.147
- @tevm/memory-client@1.0.0-next.147

## 1.0.0-next.146

### Patch Changes

- c1a3cda: pnpm up --latest all packages
- Updated dependencies [c1a3cda]
  - @tevm/memory-client@1.0.0-next.146
  - @tevm/address@1.0.0-next.146
  - @tevm/viem@1.0.0-next.146
  - @tevm/utils@1.0.0-next.146
  - @tevm/contract@1.0.0-next.146

## 1.0.0-next.145

### Patch Changes

- @tevm/viem@1.0.0-next.145
- @tevm/memory-client@1.0.0-next.145

## 1.0.0-next.144

### Patch Changes

- @tevm/viem@1.0.0-next.144
- @tevm/memory-client@1.0.0-next.144

## 1.0.0-next.143

### Patch Changes

- @tevm/viem@1.0.0-next.143
- @tevm/memory-client@1.0.0-next.143

## 1.0.0-next.142

### Patch Changes

- 407646e: BUmp every package
- Updated dependencies [407646e]
  - @tevm/viem@1.0.0-next.142
  - @tevm/contract@1.0.0-next.142
  - @tevm/memory-client@1.0.0-next.142
  - @tevm/utils@1.0.0-next.142

## 1.0.0-next.141

### Patch Changes

- Updated dependencies [2e20a42]
  - @tevm/memory-client@1.0.0-next.141
  - @tevm/viem@1.0.0-next.141

## 1.0.0-next.140

### Patch Changes

- Updated dependencies [3e2bead]
  - @tevm/memory-client@1.0.0-next.140
  - @tevm/viem@1.0.0-next.140

## 1.0.0-next.139

### Patch Changes

- @tevm/viem@1.0.0-next.139
- @tevm/memory-client@1.0.0-next.139

## 1.0.0-next.134

### Patch Changes

- @tevm/viem@1.0.0-next.134
- @tevm/memory-client@1.0.0-next.134

## 1.0.0-next.133

### Patch Changes

- @tevm/viem@1.0.0-next.133
- @tevm/memory-client@1.0.0-next.133

## 1.0.0-next.132

### Patch Changes

- Updated dependencies [bda9ff4]
- Updated dependencies [5c1da73]
- Updated dependencies [7ceb0c5]
  - @tevm/memory-client@1.0.0-next.132
  - @tevm/contract@1.0.0-next.132
  - @tevm/viem@1.0.0-next.132

## 1.0.0-next.131

### Patch Changes

- e91acbc: Improved docs testcoverage and jsdoc of all packages
- Updated dependencies [e91acbc]
  - @tevm/viem@1.0.0-next.131
  - @tevm/utils@1.0.0-next.131
  - @tevm/contract@1.0.0-next.131
  - @tevm/memory-client@1.0.0-next.131

## 1.0.0-next.130

### Patch Changes

- Updated dependencies [e962176]
  - @tevm/memory-client@1.0.0-next.130
  - @tevm/viem@1.0.0-next.130

## 1.0.0-next.129

### Patch Changes

- Updated dependencies [edbfc70]
  - @tevm/memory-client@1.0.0-next.129
  - @tevm/viem@1.0.0-next.129

## 1.0.0-next.128

### Patch Changes

- bc0c4a1: Rerelease packages
- Updated dependencies [bc0c4a1]
  - @tevm/viem@1.0.0-next.128
  - @tevm/contract@1.0.0-next.128
  - @tevm/memory-client@1.0.0-next.128
  - @tevm/utils@1.0.0-next.128

## 1.0.0-next.127

### Patch Changes

- @tevm/viem@1.0.0-next.127
- @tevm/memory-client@1.0.0-next.127

## 1.0.0-next.126

### Patch Changes

- Updated dependencies [b99de65]
  - @tevm/memory-client@1.0.0-next.126
  - @tevm/viem@1.0.0-next.126

## 1.0.0-next.125

### Patch Changes

- @tevm/viem@1.0.0-next.125
- @tevm/memory-client@1.0.0-next.125

## 1.0.0-next.124

### Patch Changes

- @tevm/viem@1.0.0-next.124
- @tevm/memory-client@1.0.0-next.124

## 1.0.0-next.123

### Patch Changes

- @tevm/viem@1.0.0-next.123
- @tevm/memory-client@1.0.0-next.123

## 1.0.0-next.122

### Patch Changes

- @tevm/viem@1.0.0-next.122
- @tevm/memory-client@1.0.0-next.122

## 1.0.0-next.121

### Patch Changes

- @tevm/viem@1.0.0-next.121
- @tevm/memory-client@1.0.0-next.121

## 1.0.0-next.120

### Patch Changes

- @tevm/viem@1.0.0-next.120
- @tevm/memory-client@1.0.0-next.120

## 1.0.0-next.119

### Patch Changes

- @tevm/viem@1.0.0-next.119
- @tevm/memory-client@1.0.0-next.119

## 1.0.0-next.118

### Patch Changes

- Updated dependencies [bfba3e7]
  - @tevm/memory-client@1.0.0-next.118
  - @tevm/utils@1.0.0-next.118
  - @tevm/viem@1.0.0-next.118
  - @tevm/contract@1.0.0-next.118

## 1.0.0-next.117

### Patch Changes

- b53712d: Fixed typo in package.json that eliminated tevm ability to treeshake
- Updated dependencies [23bb9d3]
- Updated dependencies [b53712d]
- Updated dependencies [23bb9d3]
- Updated dependencies [23bb9d3]
  - @tevm/contract@1.0.0-next.117
  - @tevm/memory-client@1.0.0-next.117
  - @tevm/viem@1.0.0-next.117
  - @tevm/utils@1.0.0-next.117

## 1.0.0-next.116

### Patch Changes

- @tevm/viem@1.0.0-next.116
- @tevm/memory-client@1.0.0-next.116

## 1.0.0-next.115

### Patch Changes

- @tevm/viem@1.0.0-next.115
- @tevm/memory-client@1.0.0-next.115

## 1.0.0-next.113

### Patch Changes

- @tevm/viem@1.0.0-next.113
- @tevm/memory-client@1.0.0-next.113

## 1.0.0-next.112

### Patch Changes

- @tevm/viem@1.0.0-next.112
- @tevm/memory-client@1.0.0-next.112

## 1.0.0-next.111

### Patch Changes

- @tevm/viem@1.0.0-next.111
- @tevm/memory-client@1.0.0-next.111

## 1.0.0-next.110

### Patch Changes

- @tevm/viem@1.0.0-next.110
- @tevm/memory-client@1.0.0-next.110

## 1.0.0-next.109

### Patch Changes

- 4c9746e: Upgrade all dependencies to latest
- Updated dependencies [4c9746e]
  - @tevm/memory-client@1.0.0-next.109
  - @tevm/contract@1.0.0-next.109
  - @tevm/viem@1.0.0-next.109
  - @tevm/utils@1.0.0-next.109

## 1.0.0-next.108

### Patch Changes

- @tevm/viem@1.0.0-next.108
- @tevm/memory-client@1.0.0-next.108

## 2.0.0-next.107

### Patch Changes

- Updated dependencies [[`4ff712a`](https://github.com/evmts/tevm-monorepo/commit/4ff712af924afdb32462aa45c10530352ae89c29)]:
  - @tevm/utils@2.0.0-next.107
  - @tevm/viem@2.0.0-next.107
  - @tevm/memory-client@2.0.0-next.107
  - @tevm/contract@2.0.0-next.107

## 2.0.0-next.105

### Patch Changes

- Updated dependencies [[`1dcfd69`](https://github.com/evmts/tevm-monorepo/commit/1dcfd6944f77493a00daa0d64590c2b0c0983a0f)]:
  - @tevm/memory-client@2.0.0-next.105
  - @tevm/viem@2.0.0-next.105
  - @tevm/utils@2.0.0-next.105
  - @tevm/contract@2.0.0-next.105

## 2.0.0-next.103

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@2.0.0-next.103
  - @tevm/memory-client@2.0.0-next.103

## 2.0.0-next.102

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@2.0.0-next.102
  - @tevm/memory-client@2.0.0-next.102

## 2.0.0-next.101

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@2.0.0-next.101
  - @tevm/memory-client@2.0.0-next.101

## 1.1.0-next.100

### Patch Changes

- [#1322](https://github.com/evmts/tevm-monorepo/pull/1322) [`6407be7`](https://github.com/evmts/tevm-monorepo/commit/6407be7736c996aa8939a0ec5ee13c3d3c34f1e5) Thanks [@roninjin10](https://github.com/roninjin10)! - Migrated to vitest for better coverage reporting

- Updated dependencies [[`6407be7`](https://github.com/evmts/tevm-monorepo/commit/6407be7736c996aa8939a0ec5ee13c3d3c34f1e5)]:
  - @tevm/memory-client@1.1.0-next.100
  - @tevm/contract@1.1.0-next.100
  - @tevm/viem@1.1.0-next.100
  - @tevm/utils@1.1.0-next.100

## 1.1.0-next.99

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.99
  - @tevm/memory-client@1.1.0-next.99

## 1.1.0-next.98

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.98
  - @tevm/memory-client@1.1.0-next.98

## 1.1.0-next.97

### Patch Changes

- Updated dependencies [[`277ed48`](https://github.com/evmts/tevm-monorepo/commit/277ed48697e1e094af5ee8bed0955c823123570e), [`e19fc84`](https://github.com/evmts/tevm-monorepo/commit/e19fc84037a72a7c2bc0dd60f6a8841a28a5f99e)]:
  - @tevm/utils@1.1.0-next.97
  - @tevm/viem@1.1.0-next.97
  - @tevm/contract@1.1.0-next.97
  - @tevm/memory-client@1.1.0-next.97

## 1.1.0-next.96

### Patch Changes

- [#1301](https://github.com/evmts/tevm-monorepo/pull/1301) [`59268b2`](https://github.com/evmts/tevm-monorepo/commit/59268b2e00423ba8f9ddf6fa89ea0070ae1023a6) Thanks [@roninjin10](https://github.com/roninjin10)! - Added sideEffect: false to package.json for better tree shaking support

- Updated dependencies [[`59268b2`](https://github.com/evmts/tevm-monorepo/commit/59268b2e00423ba8f9ddf6fa89ea0070ae1023a6)]:
  - @tevm/memory-client@1.1.0-next.96
  - @tevm/contract@1.1.0-next.96
  - @tevm/viem@1.1.0-next.96
  - @tevm/utils@1.1.0-next.96

## 1.1.0-next.95

### Patch Changes

- Updated dependencies [[`e626b40`](https://github.com/evmts/tevm-monorepo/commit/e626b40d7004e528dabf02f59c34436c9c6667ee)]:
  - @tevm/contract@1.1.0-next.95
  - @tevm/viem@1.1.0-next.95
  - @tevm/memory-client@1.1.0-next.95

## 1.1.0-next.94

### Patch Changes

- Updated dependencies [[`9cff1bb`](https://github.com/evmts/tevm-monorepo/commit/9cff1bbb1a5d87eadff5b01b288e5f46732f7c71)]:
  - @tevm/contract@1.1.0-next.94
  - @tevm/viem@1.1.0-next.94
  - @tevm/memory-client@1.1.0-next.94

## 1.1.0-next.92

### Patch Changes

- Updated dependencies [[`7af1917`](https://github.com/evmts/tevm-monorepo/commit/7af1917c2cedfed22f62f3e6edf3e6e15a8b7ac8), [`254a16a`](https://github.com/evmts/tevm-monorepo/commit/254a16aad38e4017c7621028aa405504d2e38029)]:
  - @tevm/utils@1.1.0-next.92
  - @tevm/memory-client@1.1.0-next.92
  - @tevm/viem@1.1.0-next.92
  - @tevm/contract@1.1.0-next.92

## 1.1.0-next.91

### Patch Changes

- Updated dependencies [[`7216932`](https://github.com/evmts/tevm-monorepo/commit/72169323bb89aba7165fcbedae7d024c71664333)]:
  - @tevm/utils@1.1.0-next.91
  - @tevm/viem@1.1.0-next.91
  - @tevm/contract@1.1.0-next.91
  - @tevm/memory-client@1.1.0-next.91

## 1.1.0-next.90

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.90
  - @tevm/memory-client@1.1.0-next.90

## 1.1.0-next.88

### Patch Changes

- Updated dependencies [[`e6f57e8`](https://github.com/evmts/tevm-monorepo/commit/e6f57e8ec4765b0520c850cff92370de50b1cc47), [`0136b52`](https://github.com/evmts/tevm-monorepo/commit/0136b528fade3f557406ee52d24be35cfc2a752c), [`c91776e`](https://github.com/evmts/tevm-monorepo/commit/c91776e12e72b31f8c05f936f6969b3c8c67ba60), [`c91776e`](https://github.com/evmts/tevm-monorepo/commit/c91776e12e72b31f8c05f936f6969b3c8c67ba60)]:
  - @tevm/utils@1.1.0-next.88
  - @tevm/memory-client@1.1.0-next.88
  - @tevm/contract@1.1.0-next.88
  - @tevm/viem@1.1.0-next.88

## 2.0.0-next.87

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@2.0.0-next.87
  - @tevm/memory-client@2.0.0-next.87

## 2.0.0-next.86

### Patch Changes

- [#1240](https://github.com/evmts/tevm-monorepo/pull/1240) [`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8) Thanks [@roninjin10](https://github.com/roninjin10)! - Bumped sub dep up

- Updated dependencies [[`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8), [`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8), [`b1f0504`](https://github.com/evmts/tevm-monorepo/commit/b1f0504a6be9abf08faa029e7b40fb53666293e8), [`9982b6d`](https://github.com/evmts/tevm-monorepo/commit/9982b6df5245c6c52d16c9bed6909718d109377e)]:
  - @tevm/memory-client@2.0.0-next.86
  - @tevm/contract@2.0.0-next.86
  - @tevm/viem@2.0.0-next.86
  - @tevm/utils@2.0.0-next.86

## 2.0.0-next.85

### Patch Changes

- Updated dependencies [[`8de7d8c`](https://github.com/evmts/tevm-monorepo/commit/8de7d8cab488c61b8c91c62cabb7a428c70beeb1)]:
  - @tevm/memory-client@2.0.0-next.85
  - @tevm/viem@2.0.0-next.85

## 2.0.0-next.84

### Patch Changes

- Updated dependencies [[`6595da4`](https://github.com/evmts/tevm-monorepo/commit/6595da4f4db76565057113baebce8e93e1a516f4), [`a170f0f`](https://github.com/evmts/tevm-monorepo/commit/a170f0f05a624f70cadea95f4fbaf11c00d5cadd)]:
  - @tevm/memory-client@2.0.0-next.84
  - @tevm/utils@2.0.0-next.84
  - @tevm/viem@2.0.0-next.84
  - @tevm/contract@2.0.0-next.84

## 2.0.0-next.83

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@2.0.0-next.83
  - @tevm/memory-client@2.0.0-next.83

## 2.0.0-next.80

### Patch Changes

- [#1221](https://github.com/evmts/tevm-monorepo/pull/1221) [`b0b63d2`](https://github.com/evmts/tevm-monorepo/commit/b0b63d22076f35d76898ab1094ece9668ceef95d) Thanks [@roninjin10](https://github.com/roninjin10)! - Bump bundler

- Updated dependencies [[`b0b63d2`](https://github.com/evmts/tevm-monorepo/commit/b0b63d22076f35d76898ab1094ece9668ceef95d)]:
  - @tevm/viem@2.0.0-next.80
  - @tevm/contract@2.0.0-next.80
  - @tevm/memory-client@2.0.0-next.80
  - @tevm/utils@2.0.0-next.80

## 2.0.0-next.79

### Minor Changes

- [#1210](https://github.com/evmts/tevm-monorepo/pull/1210) [`f2d4ac4`](https://github.com/evmts/tevm-monorepo/commit/f2d4ac43dab0c5affe994985851639438cb05911) Thanks [@roninjin10](https://github.com/roninjin10)! - Add compatability for viem code property

### Patch Changes

- [#1211](https://github.com/evmts/tevm-monorepo/pull/1211) [`f51ef40`](https://github.com/evmts/tevm-monorepo/commit/f51ef4007f53b2ca6d4ebff770104d9e9f462ea3) Thanks [@roninjin10](https://github.com/roninjin10)! - Update all packages for new tevm contract changes"

- [#1219](https://github.com/evmts/tevm-monorepo/pull/1219) [`a8070b7`](https://github.com/evmts/tevm-monorepo/commit/a8070b769da6695d5e27569809f8ac86866b081d) Thanks [@roninjin10](https://github.com/roninjin10)! - Making sure every package releases

- Updated dependencies [[`6469208`](https://github.com/evmts/tevm-monorepo/commit/646920872b48bb48984b104c2e3960d31b4ecb0a), [`f51ef40`](https://github.com/evmts/tevm-monorepo/commit/f51ef4007f53b2ca6d4ebff770104d9e9f462ea3), [`f51ef40`](https://github.com/evmts/tevm-monorepo/commit/f51ef4007f53b2ca6d4ebff770104d9e9f462ea3), [`a8070b7`](https://github.com/evmts/tevm-monorepo/commit/a8070b769da6695d5e27569809f8ac86866b081d), [`f2d4ac4`](https://github.com/evmts/tevm-monorepo/commit/f2d4ac43dab0c5affe994985851639438cb05911), [`84a6d9c`](https://github.com/evmts/tevm-monorepo/commit/84a6d9caae5e72246933d72e8721d466b238cf81)]:
  - @tevm/contract@2.0.0-next.79
  - @tevm/memory-client@2.0.0-next.79
  - @tevm/viem@2.0.0-next.79
  - @tevm/utils@2.0.0-next.79

## 1.1.0-next.78

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.78
  - @tevm/memory-client@1.1.0-next.78

## 1.1.0-next.77

### Patch Changes

- [#1200](https://github.com/evmts/tevm-monorepo/pull/1200) [`398daa0`](https://github.com/evmts/tevm-monorepo/commit/398daa059ed1c4373200da1a114ef07d156b207d) Thanks [@roninjin10](https://github.com/roninjin10)! - Rerelease tevm packages

- Updated dependencies [[`398daa0`](https://github.com/evmts/tevm-monorepo/commit/398daa059ed1c4373200da1a114ef07d156b207d)]:
  - @tevm/viem@1.1.0-next.77
  - @tevm/contract@1.1.0-next.77
  - @tevm/memory-client@1.1.0-next.77
  - @tevm/utils@1.1.0-next.77

## 1.1.0-next.76

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.76
  - @tevm/memory-client@1.1.0-next.76

## 1.1.0-next.75

### Patch Changes

- Updated dependencies [[`db7bfc7`](https://github.com/evmts/tevm-monorepo/commit/db7bfc7bac341e29e2df20569347eb019e2d37a7)]:
  - @tevm/utils@1.1.0-next.75
  - @tevm/viem@1.1.0-next.75
  - @tevm/contract@1.1.0-next.75
  - @tevm/memory-client@1.1.0-next.75

## 1.1.0-next.74

### Minor Changes

- [#1186](https://github.com/evmts/tevm-monorepo/pull/1186) [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a) Thanks [@roninjin10](https://github.com/roninjin10)! - Implemented new typesafe error system based on viem errors and the JSON-RPC spec for error codes. All errors come with a typesafe `name` property along with link to docs about the error. They also have a `code` property that maps to ethereum JSON-RPC error codes. All concrete errors are implemented in the `@tevm/errors` package. Each function will then export a union error type of all the errors it and it's sub-functions can throw.

### Patch Changes

- [#1186](https://github.com/evmts/tevm-monorepo/pull/1186) [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a) Thanks [@roninjin10](https://github.com/roninjin10)! - Moved files around to colocate code better. Some packages are disappearing
  - Tevm/Zod is now part of Tevm/actions
  - Tevm/actions-types moved to Tevm/actions
  - Tevm/procedures-types moved to Tevm/procedures

- Updated dependencies [[`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a), [`7765446`](https://github.com/evmts/tevm-monorepo/commit/7765446beec1391a00f3d3dd8d015d5205e0371a)]:
  - @tevm/contract@1.1.0-next.74
  - @tevm/viem@1.1.0-next.74
  - @tevm/utils@1.1.0-next.74
  - @tevm/memory-client@1.1.0-next.74

## 1.1.0-next.73

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.73
  - @tevm/memory-client@1.1.0-next.73

## 1.1.0-next.72

### Minor Changes

- [`4094ead`](https://github.com/evmts/tevm-monorepo/commit/4094eadc105790d4e4046187772a8cdbf28c0ef9) - Fix changesets

### Patch Changes

- Updated dependencies [[`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa), [`719e083`](https://github.com/evmts/tevm-monorepo/commit/719e0837fe56e61cb7c9b19152a943e664a4ebf5), [`3a06dbd`](https://github.com/evmts/tevm-monorepo/commit/3a06dbd3892dff10436741a03364d37b763f3c32), [`4094ead`](https://github.com/evmts/tevm-monorepo/commit/4094eadc105790d4e4046187772a8cdbf28c0ef9), [`719e083`](https://github.com/evmts/tevm-monorepo/commit/719e0837fe56e61cb7c9b19152a943e664a4ebf5), [`719e083`](https://github.com/evmts/tevm-monorepo/commit/719e0837fe56e61cb7c9b19152a943e664a4ebf5), [`17a3ea3`](https://github.com/evmts/tevm-monorepo/commit/17a3ea3715fbce4767aee444ec6b5d995d37c6aa)]:
  - @tevm/utils@1.1.0-next.72
  - @tevm/memory-client@1.1.0-next.72
  - @tevm/viem@1.1.0-next.72
  - @tevm/contract@1.1.0-next.72

## 1.1.0-next.71

### Patch Changes

- Updated dependencies [[`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480), [`18fc9b5`](https://github.com/evmts/tevm-monorepo/commit/18fc9b574b85eb648d3fb8619c05db4bc83b4480)]:
  - @tevm/memory-client@1.1.0-next.71
  - @tevm/viem@1.1.0-next.71

## 1.1.0-next.70

### Patch Changes

- [#1166](https://github.com/evmts/tevm-monorepo/pull/1166) [`60f3276`](https://github.com/evmts/tevm-monorepo/commit/60f3276a241935b4756f4adf2531d5fabce520a8) Thanks [@roninjin10](https://github.com/roninjin10)! - Updated viem to latest

- [#1170](https://github.com/evmts/tevm-monorepo/pull/1170) [`ee1a52d`](https://github.com/evmts/tevm-monorepo/commit/ee1a52d0be3e91b1b9667226cc32d54d87221113) Thanks [@roninjin10](https://github.com/roninjin10)! - Moved viem to a peer dependency

- Updated dependencies [[`60f3276`](https://github.com/evmts/tevm-monorepo/commit/60f3276a241935b4756f4adf2531d5fabce520a8), [`ee1a52d`](https://github.com/evmts/tevm-monorepo/commit/ee1a52d0be3e91b1b9667226cc32d54d87221113)]:
  - @tevm/memory-client@1.1.0-next.70
  - @tevm/viem@1.1.0-next.70
  - @tevm/utils@1.1.0-next.70
  - @tevm/contract@1.1.0-next.70

## 1.1.0-next.69

### Patch Changes

- [#1163](https://github.com/evmts/tevm-monorepo/pull/1163) [`eb80103`](https://github.com/evmts/tevm-monorepo/commit/eb80103442991a0bbe8342f1e237cb52b1a8cc9e) Thanks [@roninjin10](https://github.com/roninjin10)! - Fix bad publish

- Updated dependencies [[`eb80103`](https://github.com/evmts/tevm-monorepo/commit/eb80103442991a0bbe8342f1e237cb52b1a8cc9e)]:
  - @tevm/viem@1.1.0-next.69
  - @tevm/contract@1.1.0-next.69

## 1.1.0-next.62

### Patch Changes

- Updated dependencies [[`efc5998`](https://github.com/evmts/tevm-monorepo/commit/efc5998db8b0f90cd68e6d7fc906826a4b55951c)]:
  - @tevm/contract@1.1.0-next.62
  - @tevm/viem@1.1.0-next.60

## 1.1.0-next.60

### Patch Changes

- [#1127](https://github.com/evmts/tevm-monorepo/pull/1127) [`1314a07`](https://github.com/evmts/tevm-monorepo/commit/1314a0770007dd3aa8a4762ddbec62ac60c1dfb6) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bad release from lack of changeset

- Updated dependencies [[`1314a07`](https://github.com/evmts/tevm-monorepo/commit/1314a0770007dd3aa8a4762ddbec62ac60c1dfb6)]:
  - @tevm/viem@1.1.0-next.60
  - @tevm/contract@1.1.0-next.60

## 1.1.0-next.56

### Patch Changes

- Updated dependencies [[`9eeba47`](https://github.com/evmts/tevm-monorepo/commit/9eeba478f249b8c1bf654607206b61f95c9c9784)]:
  - @tevm/contract@1.1.0-next.56
  - @tevm/viem@1.1.0-next.52

## 1.1.0-next.52

### Patch Changes

- [#1088](https://github.com/evmts/tevm-monorepo/pull/1088) [`65e4089`](https://github.com/evmts/tevm-monorepo/commit/65e40891fca12fc7fde5d1e177527cd70b28cb1f) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug with failing to include changeset for tx package. Bumping every package just to be safe

- Updated dependencies [[`65e4089`](https://github.com/evmts/tevm-monorepo/commit/65e40891fca12fc7fde5d1e177527cd70b28cb1f)]:
  - @tevm/viem@1.1.0-next.52
  - @tevm/contract@1.1.0-next.52

## 1.1.0-next.47

### Patch Changes

- [#1064](https://github.com/evmts/tevm-monorepo/pull/1064) [`85d9143`](https://github.com/evmts/tevm-monorepo/commit/85d9143262396416a5d94b527f7bd3148ab51069) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed test-utils package being mistakedly private

- Updated dependencies [[`85d9143`](https://github.com/evmts/tevm-monorepo/commit/85d9143262396416a5d94b527f7bd3148ab51069)]:
  - @tevm/viem@1.1.0-next.47
  - @tevm/contract@1.1.0-next.47

## 1.1.0-next.46

### Patch Changes

- Updated dependencies []:
  - @tevm/viem@1.1.0-next.46

## 1.1.0-next.45

### Patch Changes

- [#1002](https://github.com/evmts/tevm-monorepo/pull/1002) [`95ecf92`](https://github.com/evmts/tevm-monorepo/commit/95ecf927b4c93aff6007887c0d72579ebe50d423) Thanks [@roninjin10](https://github.com/roninjin10)! - Updated all of tevm to latest version of Ethereumjs. This update adds support for 4844, fixes major bugs in tevm regarding browser compatibility, and an issue that was causing tevm to crash in Next.js app router.

- [#985](https://github.com/evmts/tevm-monorepo/pull/985) [`07a10a3`](https://github.com/evmts/tevm-monorepo/commit/07a10a3eeef7a417d43a492668da1bf35db0e921) Thanks [@roninjin10](https://github.com/roninjin10)! - Upgraded all deps to latest version

- Updated dependencies [[`07a10a3`](https://github.com/evmts/tevm-monorepo/commit/07a10a3eeef7a417d43a492668da1bf35db0e921)]:
  - @tevm/contract@1.1.0-next.45
  - @tevm/viem@1.1.0-next.45

## 1.0.0-next.41

### Patch Changes

- Updated dependencies [[`80e199cff2c2cf0125f1ed62262ca32502f7c619`](https://github.com/evmts/tevm-monorepo/commit/80e199cff2c2cf0125f1ed62262ca32502f7c619)]:
  - @tevm/viem@1.0.0-next.41

## 1.0.0-next.40

### Patch Changes

- [#962](https://github.com/evmts/tevm-monorepo/pull/962) [`64c3c6dd09c236c516b117a506380028c3154c4a`](https://github.com/evmts/tevm-monorepo/commit/64c3c6dd09c236c516b117a506380028c3154c4a) Thanks [@roninjin10](https://github.com/roninjin10)! - Added docs for all packages to https://tevm.sh

- Updated dependencies [[`64c3c6dd09c236c516b117a506380028c3154c4a`](https://github.com/evmts/tevm-monorepo/commit/64c3c6dd09c236c516b117a506380028c3154c4a)]:
  - @tevm/viem@1.0.0-next.40
  - @tevm/contract@1.0.0-next.40

## 1.0.0-next.39

### Minor Changes

- [#943](https://github.com/evmts/tevm-monorepo/pull/943) [`fd87149043176fb085cd2b162531c1692c46eb8f`](https://github.com/evmts/tevm-monorepo/commit/fd87149043176fb085cd2b162531c1692c46eb8f) Thanks [@roninjin10](https://github.com/roninjin10)! - Added new @tevm/utils package @tevm/decorators package and @tevm/base-client package. The @tevm/utils package has utils used throughout all of tevm. @tevm/base-client has a base client that can be decorated with actions like a viem client. The @tevm/decorators has decorators that can be added to @tevm/base

### Patch Changes

- Updated dependencies [[`fd87149043176fb085cd2b162531c1692c46eb8f`](https://github.com/evmts/tevm-monorepo/commit/fd87149043176fb085cd2b162531c1692c46eb8f)]:
  - @tevm/contract@1.0.0-next.39
  - @tevm/viem@1.0.0-next.39

## 1.0.0-next.38

### Patch Changes

- Updated dependencies [[`5968a2439309bc93d01472b729809d9508c838bc`](https://github.com/evmts/tevm-monorepo/commit/5968a2439309bc93d01472b729809d9508c838bc)]:
  - @tevm/viem@1.0.0-next.38

## 1.0.0-next.34

### Patch Changes

- Updated dependencies [[`3827743abb060538b5688706de6954410c16ca6d`](https://github.com/evmts/tevm-monorepo/commit/3827743abb060538b5688706de6954410c16ca6d)]:
  - @tevm/contract@1.0.0-next.34
  - @tevm/viem@1.0.0-next.33

## 1.0.0-next.33

### Minor Changes

- [#890](https://github.com/evmts/tevm-monorepo/pull/890) [`64db695b4bf00b1e06909b960e9a498e520f1d73`](https://github.com/evmts/tevm-monorepo/commit/64db695b4bf00b1e06909b960e9a498e520f1d73) Thanks [@roninjin10](https://github.com/roninjin10)! - Updated tevm call actions to not modify the state by default unless createTransaction: true is set

### Patch Changes

- Updated dependencies [[`64db695b4bf00b1e06909b960e9a498e520f1d73`](https://github.com/evmts/tevm-monorepo/commit/64db695b4bf00b1e06909b960e9a498e520f1d73)]:
  - @tevm/viem@1.0.0-next.33

## 1.0.0-next.32

### Patch Changes

- Updated dependencies [[`0ea92a4a50e5daa90a26a5b168a0b75926103360`](https://github.com/evmts/tevm-monorepo/commit/0ea92a4a50e5daa90a26a5b168a0b75926103360)]:
  - @tevm/viem@1.0.0-next.32

## 1.0.0-next.30

### Patch Changes

- Updated dependencies [[`d3d2f0f3322ac476347151840cd0ee42a5a18c56`](https://github.com/evmts/tevm-monorepo/commit/d3d2f0f3322ac476347151840cd0ee42a5a18c56)]:
  - @tevm/viem@1.0.0-next.30

## 1.0.0-next.28

### Patch Changes

- [#913](https://github.com/evmts/tevm-monorepo/pull/913) [`06268ffeebaec950d1606732c4eb6fd5f9bb77d5`](https://github.com/evmts/tevm-monorepo/commit/06268ffeebaec950d1606732c4eb6fd5f9bb77d5) Thanks [@roninjin10](https://github.com/roninjin10)! - Fixed bug with packages linking to older versions of tevm

- Updated dependencies [[`06268ffeebaec950d1606732c4eb6fd5f9bb77d5`](https://github.com/evmts/tevm-monorepo/commit/06268ffeebaec950d1606732c4eb6fd5f9bb77d5)]:
  - @tevm/viem@1.0.0-next.28
  - @tevm/contract@1.0.0-next.28

## 1.0.0-next.26

### Minor Changes

- [#904](https://github.com/evmts/tevm-monorepo/pull/904) [`b367229ff0dde9c6f1b2888913b3103e5caad95d`](https://github.com/evmts/tevm-monorepo/commit/b367229ff0dde9c6f1b2888913b3103e5caad95d) Thanks [@roninjin10](https://github.com/roninjin10)! - Added eth_accounts eth_sign and eth_signTransaction JSON-RPC support. Added ethAccounts ethSign and ethSignTransaction actions. Added `accounts` prop to tevm client. The accounts used are the test accounts that are also used by ganache anvil and hardhat

### Patch Changes

- Updated dependencies [[`b367229ff0dde9c6f1b2888913b3103e5caad95d`](https://github.com/evmts/tevm-monorepo/commit/b367229ff0dde9c6f1b2888913b3103e5caad95d)]:
  - @tevm/viem@1.0.0-next.26

## 1.0.0-next.25

### Patch Changes

- Updated dependencies [[`2bd52ba53367bd0ee5280aab21f9308fd0368116`](https://github.com/evmts/tevm-monorepo/commit/2bd52ba53367bd0ee5280aab21f9308fd0368116)]:
  - @tevm/viem@1.0.0-next.25

## 1.0.0-next.24

### Minor Changes

- [#882](https://github.com/evmts/tevm-monorepo/pull/882) [`47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d`](https://github.com/evmts/tevm-monorepo/commit/47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d) Thanks [@roninjin10](https://github.com/roninjin10)! - Changed gasLimit to gas in all params to be more consistent with ethereum spec

- [#882](https://github.com/evmts/tevm-monorepo/pull/882) [`47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d`](https://github.com/evmts/tevm-monorepo/commit/47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d) Thanks [@roninjin10](https://github.com/roninjin10)! - Added ethCall support to all clients

### Patch Changes

- Updated dependencies [[`47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d`](https://github.com/evmts/tevm-monorepo/commit/47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d), [`47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d`](https://github.com/evmts/tevm-monorepo/commit/47d7399f4e5cab5bd2e09cd08fe359bcfb7d6a8d)]:
  - @tevm/viem@1.0.0-next.24

## 1.0.0-next.23

### Patch Changes

- [#862](https://github.com/evmts/tevm-monorepo/pull/862) [`f217fa4dc2f730cc109940ef36872229ae9f26d3`](https://github.com/evmts/tevm-monorepo/commit/f217fa4dc2f730cc109940ef36872229ae9f26d3) Thanks [@roninjin10](https://github.com/roninjin10)! - - Renamed MemoryTevm MemoryClient
  - Renamed TevmClient HttpClient
  - Replaced @tevm/actions-types package with @tevm/actions-types, @tevm/client-types, and @tevm/procedures-types packages
  - Moved errors to @tevm/errors
  - Moved bundler packages out of tevm and to @tevm/bundler package
  - Minimized packages exposed in tevm package
  - Fixed bug with missing types exports
- Updated dependencies [[`f217fa4dc2f730cc109940ef36872229ae9f26d3`](https://github.com/evmts/tevm-monorepo/commit/f217fa4dc2f730cc109940ef36872229ae9f26d3), [`37b936fd4a8095cd79875f5f1ca43f09442e653f`](https://github.com/evmts/tevm-monorepo/commit/37b936fd4a8095cd79875f5f1ca43f09442e653f)]:
  - @tevm/viem@1.0.0-next.23
  - @tevm/contract@1.0.0-next.23

## 1.0.0-next.22

### Patch Changes

- Updated dependencies [[`8b3218b1`](https://github.com/evmts/tevm-monorepo/commit/8b3218b129ed43cf173a369cbe6b636365748e77), [`39a5b5e5`](https://github.com/evmts/tevm-monorepo/commit/39a5b5e52c704d1661b235b271e68129e7dc2a80), [`3b5f6729`](https://github.com/evmts/tevm-monorepo/commit/3b5f67291550b590dda16471059a05bd10fe324d), [`d514d111`](https://github.com/evmts/tevm-monorepo/commit/d514d111ff6b479fbbac07083477d59d70de1290), [`98d76506`](https://github.com/evmts/tevm-monorepo/commit/98d76506e5947678eb34127dcc6e4da7fa13cb68)]:
  - @tevm/vm@1.0.0-next.22
  - @tevm/viem@1.0.0-next.22
  - @tevm/contract@1.0.0-next.22
