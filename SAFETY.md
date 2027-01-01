# TEVM safety audit

TEVM's JavaScript is a host over the native ZEVM engine. It has no allocator and no `unsafe` code, so this audit covers the boundaries where the host can corrupt state, leak a native handle, or act on untrusted input. Every boundary site in the shipped sources has one row below, and `scripts/check-safety-audit.py` fails CI when the sources and the rows disagree.

## What is audited

The linter scans every runtime source file under `packages/*/src`, `extensions/*/src`, `cli/src`, and `tevm/` (tests, fixtures, benchmarks, generated contract artifacts, built root re-export shims, and `.d.ts` files excluded) for these categories:

| Category | Sites matched | Risk |
| --- | --- | --- |
| `state-mutation` | String literals of `anvil_*`, `evm_*`, `hardhat_*`, `tevm_*`, `eth_send*` methods | A request that changes node state or configuration |
| `backend-dispatch` | `.rpc(` and `.rpcAsync(` calls | A serialized request handed to the engine: the only path to EVM state |
| `engine-lifecycle` | `createRequire`, `new NativeNode`, `WebAssembly.`, dynamic `import(`, backend `close()` and `free()` | Loading, constructing, and releasing the native addon or WASM module |
| `network` | `fetch(`, `createServer(`, `.listen(`, `new WebSocketServer`, `http(` transports | Sockets and upstream fork I/O |
| `untrusted-parse` | `JSON.parse(`, `new TextDecoder`, `new StringDecoder` | Bytes or text from a backend, socket, or file turned into values |
| `process-fs-env` | `process.env`, `child_process`, file reads and writes | Access to the host process and filesystem |
| `dynamic-code` | `eval(`, `new Function(` | Code built from data. The shipped sources have no such site |

Execution, gas accounting, nonce and balance rules, snapshot storage, fork caching, and JSON-RPC quantity parsing live in ZEVM, Voltaire, and Guillotine Mini. Those repositories carry their own audits. TEVM checks that behavior from outside with the differential suites in `specs/lean/` and the fuzz campaign in `verify/fuzz/`.

## Evidence tiers

Each row claims the strongest tier its evidence supports. The linter rejects a tier without matching evidence.

| Tier | Meaning | Accepted evidence |
| --- | --- | --- |
| `[FV]` | Proved for all inputs of a model pinned to the source | A Lean theorem (`file.lean::Name`) or an SMT proof in `verify/smt/proofs/` |
| `[FUZZ]` | Checked on randomized or coverage-guided inputs | A fuzz or differential-fuzz harness |
| `[TEST]` | Checked on chosen inputs | A unit or integration test |
| `[ARG]` | Argued in prose | A written argument of at least 60 characters |

A `[FV]` row holds for the model. Two mechanisms tie the model to the code. `verify/smt/model_pins.json` hashes the modeled source span, so an edit fails the SMT suite until the model is reviewed. The Lean models are compiled into oracles that the `diff-fuzz.test.mjs` suites compare with the live JavaScript.

## Boundary inventory

| Site | Category | Count | Tier | Evidence | Invariant |
| --- | --- | --- | --- | --- | --- |
| `cli/src/cli.tsx` | engine-lifecycle | 2 | [TEST] | `cli/src/tests/cli-integration.spec.ts` | Dynamically imports `pastel` or the direct action runner based on parsed CLI flags; startup failures report an error and set exit code 1. |
| `cli/src/cli.tsx` | process-fs-env | 1 | [TEST] | `cli/src/tests/cli-integration.spec.ts` | Reads `process.env` only to inspect CLI mode flags before launching Pastel or direct execution. |
| `cli/src/commands/action/index.tsx` | process-fs-env | 1 | [ARG] | none | Reads `process.env.TEVM_ACTION` only as the interactive action selector default; no shell or filesystem mutation occurs here. |
| `cli/src/commands/compile.tsx` | process-fs-env | 1 | [TEST] | `cli/src/tests/cli-integration.spec.ts` | Reads `TEVM_JSON` / CLI flags and delegates Solidity compilation to `compile-solidity.ts` confined to the working project. |
| `cli/src/commands/create.tsx` | process-fs-env | 3 | [ARG] | none | Scaffolds a new project into the user-specified directory using `mkdirSync`/`writeFileSync` and `spawn` only when the user explicitly runs `tevm create`. |
| `cli/src/commands/dumpState.tsx` | process-fs-env | 1 | [TEST] | `cli/src/commands/command-builders.spec.ts` | Writes the JSON state dump to the user-supplied `--output` path only when explicitly requested. |
| `cli/src/commands/generate.tsx` | process-fs-env | 1 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Delegates artifact/binding generation to `generate-solidity.ts` using paths scoped to the user's current working directory. |
| `cli/src/commands/index.tsx` | process-fs-env | 1 | [ARG] | none | Reads `process.env` only to initialize interactive CLI home-tab display options; performs no writes or subprocess execution. |
| `cli/src/commands/loadState.tsx` | process-fs-env | 1 | [TEST] | `cli/src/commands/command-builders.spec.ts` | Reads the JSON state file explicitly named by the user before passing it to `tevm_loadState`. |
| `cli/src/commands/loadState.tsx` | untrusted-parse | 2 | [TEST] | `cli/src/commands/command-builders.spec.ts` | Parses user-provided inline or file JSON state payloads and fails cleanly on malformed JSON before dispatching RPC calls. |
| `cli/src/commands/serve.tsx` | process-fs-env | 1 | [TEST] | `cli/src/utils/server.spec.ts` | Reads `TEVM_*` environment defaults for server options and validates host, port, and fork block strictly before binding. |
| `cli/src/commands/session.tsx` | engine-lifecycle | 1 | [TEST] | `cli/src/utils/session.spec.ts` | Lazily imports `@tevm/memory-client` to bootstrap and dump initial session state and closes the client before exiting. |
| `cli/src/commands/session.tsx` | network | 1 | [TEST] | `cli/src/utils/session.spec.ts` | Creates an HTTP fork transport only when the user passes `--fork`, using the explicit fork URL. |
| `cli/src/commands/session.tsx` | process-fs-env | 2 | [TEST] | `cli/src/utils/session.spec.ts` | Manages named session files strictly inside the configured sessions directory via validated session IDs. |
| `cli/src/commands/tsc.tsx` | process-fs-env | 3 | [ARG] | none | Invokes the local project TypeScript compiler binary via `spawn` with `shell: false`, bounded output buffering, and explicit user invocation (`tevm tsc`). |
| `cli/src/hooks/useAction.tsx` | process-fs-env | 1 | [TEST] | `cli/src/components/cli-components.spec.tsx` | Reads `process.env` only for boolean CLI output formatting flags (`TEVM_JSON`, `TEVM_FORMAT_JSON`). |
| `cli/src/utils/cli-abi-parsers.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/cli-parsers.spec.ts` | Reads JSON ABI files explicitly passed on the CLI before schema validation. |
| `cli/src/utils/cli-abi-parsers.ts` | untrusted-parse | 1 | [FUZZ] | `test/fuzz/src/cli-parsers-session.fuzz.spec.ts`<br>`cli/src/utils/cli-parsers.spec.ts` | Parses inline or file ABI JSON and validates array/event structure before returning ABI definitions. |
| `cli/src/utils/cli-parsers.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/cli-parsers.spec.ts` | Reads JSON argument files explicitly passed on the CLI before schema/integer validation. |
| `cli/src/utils/cli-parsers.ts` | untrusted-parse | 3 | [FUZZ] | `test/fuzz/src/cli-parsers-session.fuzz.spec.ts`<br>`cli/src/utils/cli-parsers.spec.ts` | Parses CLI JSON inputs with unsafe-integer rejection (>53-bit literals) and strict type checks before passing args to viem or RPC. |
| `cli/src/utils/clients.js` | network | 1 | [TEST] | `cli/src/utils/clients.spec.ts` | Connects to the caller-specified JSON-RPC HTTP endpoint with a 30s request timeout. |
| `cli/src/utils/compile-solidity.ts` | process-fs-env | 7 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Confines Solidity source/import reads and artifact writes strictly inside the resolved project root via realpath boundary checks. |
| `cli/src/utils/compile-solidity.ts` | untrusted-parse | 1 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Parses standard JSON compiler output from the local `solc` package and surfaces compiler diagnostics cleanly. |
| `cli/src/utils/create-args.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/cli-helpers.spec.ts` | Reads `TEVM_*` environment defaults via strict boolean/integer parsers when constructing CLI action arguments. |
| `cli/src/utils/create-options.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/outputAndOptions.spec.ts` | Reads `TEVM_*` environment defaults for CLI option schemas without executing commands or touching the filesystem. |
| `cli/src/utils/editor.js` | engine-lifecycle | 2 | [TEST] | `cli/src/utils/editor.spec.ts` | Evaluates the user's edited local option file via Node's native TypeScript runner inside an isolated `mkdtempSync` directory. |
| `cli/src/utils/editor.js` | process-fs-env | 11 | [TEST] | `cli/src/utils/editor.spec.ts` | Spawns the user's `$EDITOR` with `shell: false`, writes temp files in an exclusive `mkdtempSync` directory, and removes them in `finally`. |
| `cli/src/utils/editor.js` | untrusted-parse | 1 | [TEST] | `cli/src/utils/editor.spec.ts` | Parses the JSON output serialized by the user's edited options script and rejects malformed values cleanly. |
| `cli/src/utils/execute-direct-action.ts` | engine-lifecycle | 2 | [TEST] | `cli/src/utils/execute-direct-action.spec.ts` | Lazily loads `@tevm/memory-client` and closes ephemeral clients in `finally` across direct, forked, and session runs. |
| `cli/src/utils/execute-direct-action.ts` | network | 1 | [TEST] | `cli/src/utils/execute-direct-action.spec.ts` | Opens an HTTP transport only to the user's explicit `--rpc` or `--fork` URL. |
| `cli/src/utils/execute-direct-action.ts` | state-mutation | 7 | [TEST] | `cli/src/utils/execute-direct-action.spec.ts` | Dispatches mutating `anvil_*`/`evm_*`/`tevm_*` requests directly to `--rpc` when targeting a live node and persists session state only after mutating actions. |
| `cli/src/utils/generate-solidity.ts` | engine-lifecycle | 2 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Dynamically resolves local Solidity/TypeScript generator helpers from the project toolchain. |
| `cli/src/utils/generate-solidity.ts` | process-fs-env | 3 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Writes generated `.d.ts` / `.js` contract bindings only into caller-specified output paths with collision disambiguation. |
| `cli/src/utils/global-options.ts` | process-fs-env | 4 | [TEST] | `cli/src/utils/global-options.spec.ts` | Reads `TEVM_*` environment defaults and validates global CLI mode flags (`--local`, `--session`, `--queue`, `--json`). |
| `cli/src/utils/output.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/output.spec.ts` | Reads `TEVM_JSON` / `TEVM_FORMAT_JSON` via strict boolean parsing to select human vs JSON formatting. |
| `cli/src/utils/output.ts` | untrusted-parse | 1 | [TEST] | `cli/src/utils/output.spec.ts` | Uses cycle-, BigInt-, Map-, Set-, and Error-safe serialization for CLI JSON output without throwing. |
| `cli/src/utils/parse-cli-abi.ts` | process-fs-env | 1 | [TEST] | `cli/src/utils/cli-parsers.spec.ts` | Reads a user-specified ABI JSON file when the `--abi` argument refers to an existing file path. |
| `cli/src/utils/parse-cli-abi.ts` | untrusted-parse | 1 | [TEST] | `cli/src/utils/cli-parsers.spec.ts` | Parses inline or file ABI JSON and validates array/artifact structure before returning ABI entries. |
| `cli/src/utils/project-tool.ts` | engine-lifecycle | 3 | [TEST] | `cli/src/utils/solidity-tools.spec.ts` | Resolves project-local tools (`solc`, `typescript`) via `createRequire` anchored to the current project directory. |
| `cli/src/utils/server.ts` | network | 2 | [TEST] | `cli/src/utils/server.spec.ts` | Binds the TEVM HTTP JSON-RPC server on the configured host/port, attaches one-shot listen error handling, and tears down connections on close/signal. |
| `cli/src/utils/session.ts` | process-fs-env | 12 | [FUZZ] | `test/fuzz/src/cli-parsers-session.fuzz.spec.ts`<br>`cli/src/utils/session.spec.ts` | Rejects path traversal (`.`, `..`, separators) in session IDs, serializes writes via stale-PID-recovering locks, and writes atomically via unique temp files. |
| `cli/src/utils/session.ts` | untrusted-parse | 2 | [FUZZ] | `test/fuzz/src/cli-parsers-session.fuzz.spec.ts`<br>`cli/src/utils/session.spec.ts` | Parses persisted session JSON and validates schema version, state shape, block height, and pending transaction hex arrays before restoring. |
| `cli/src/utils/templates.js` | network | 1 | [ARG] | none | Downloads project starter templates over HTTPS only when the user explicitly runs `tevm create` with a remote template option. |
| `packages/actions/src/applyStateOverride.js` | state-mutation | 4 | [FUZZ] | `test/fuzz/src/simulate-and-backends.fuzz.spec.ts`<br>`packages/actions/src/tevmSimulate.spec.ts` | Overrides are written only by `simulateWithSnapshot`, inside the `withSnapshot` scope that reverts them. |
| `packages/actions/src/simulateWithSnapshot.js` | state-mutation | 3 | [FUZZ] | `test/fuzz/src/simulate-and-backends.fuzz.spec.ts`<br>`packages/actions/src/tevmSimulate.spec.ts` | Impersonation starts only for a non-managed sender and stops in `finally`, pending txs are dropped inside `withSnapshot`, and cleanup errors preserve the call error via `AggregateError`. |
| `packages/actions/src/tevmCall.js` | state-mutation | 2 | [FUZZ] | `packages/memory-client/src/memoryClient.fuzz.spec.ts`<br>`test/fuzz/src/evm-state-machine.fuzz.spec.ts`<br>`packages/actions/src/nativeActions.spec.ts` | A transaction is sent and mined only when the caller sets `addToBlockchain`; a plain call is `eth_call`. |
| `packages/actions/src/tevmDeal.js` | state-mutation | 1 | [TEST] | `packages/actions/src/tevmDeal.spec.ts` | Native deals call `anvil_setBalance` once. ERC-20 deals write through `withStorageRollback` and verify `balanceOf` before returning. |
| `packages/actions/src/tevmDumpState.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | `anvil_dumpState` reads state; it matches the mutation pattern by its namespace only. |
| `packages/actions/src/tevmLoadState.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | Replaces state with a caller-supplied dump; the native engine validates the dump format. |
| `packages/actions/src/tevmMine.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | Mines the requested number of blocks through one `anvil_mine` request. |
| `packages/actions/src/tevmSetAccount.js` | state-mutation | 4 | [FUZZ] | `test/fuzz/src/abi-memory-client.fuzz.spec.ts`<br>`packages/actions/src/nativeActions.spec.ts` | Each provided field maps to one native setter; omitted fields send nothing. |
| `packages/actions/src/withSnapshot.js` | state-mutation | 2 | [FV] | `verify/smt/proofs/snapshot_revert_always_attempted_and_checked.smt2`<br>`packages/actions/src/tevmSimulate.spec.ts` | The callback outcome is delivered only after `evm_revert` answered `true`; a failed revert always throws. |
| `packages/actions/src/withStorageRollback.js` | state-mutation | 1 | [FV] | `specs/lean/transition/TransitionSpec.lean::Rollback.original_exit_restores`<br>`verify/smt/proofs/storage_rollback_original_exit_restores.smt2`<br>`specs/lean/transition/diff-fuzz.test.mjs` | When the callback's own error is rethrown the slot holds the saved word; otherwise an `AggregateError` reports the failed restore. |
| `packages/http-client/src/createHttpClient.js` | network | 1 | [TEST] | `packages/http-client/src/createHttpClient.spec.ts` | Opens a viem HTTP transport to the URL the caller passes; no URL is derived from request data. |
| `packages/jsonrpc/src/createJsonRpcFetcher.js` | untrusted-parse | 1 | [FUZZ] | `packages/jsonrpc/src/jsonrpc.fuzz.spec.ts`<br>`test/fuzz/jazzer/jsonrpc-fetcher.fuzz.mjs` | Error `data` is re-serialized through JSON so a BigInt or cyclic value cannot escape; failure yields no `data`. |
| `packages/mcp/src/agentTools.js` | state-mutation | 4 | [FUZZ] | `test/fuzz/src/mcp.fuzz.spec.ts`<br>`packages/mcp/src/agentTools.spec.ts` | Impersonation and snapshot tools forward one request each for the session the caller names. |
| `packages/mcp/src/compileSolidity.js` | engine-lifecycle | 2 | [TEST] | `packages/mcp/src/compileProject.spec.ts` | Lazily loads the pinned `solc` module via `createRequire` on first compile so server startup avoids eager WASM initialization. |
| `packages/mcp/src/compileSolidity.js` | untrusted-parse | 1 | [TEST] | `packages/mcp/src/compileProject.spec.ts` | Parses the JSON the pinned solc build returns for input this process built. |
| `packages/mcp/src/createImportResolver.js` | process-fs-env | 1 | [FUZZ] | `test/fuzz/src/mcp-security.fuzz.spec.ts`<br>`packages/mcp/src/compileProject.spec.ts` | Reads Solidity imports resolved against the project root and its remappings. |
| `packages/mcp/src/createSessionManager.js` | network | 1 | [FUZZ] | `test/fuzz/src/mcp-security.fuzz.spec.ts`<br>`packages/mcp/src/createSessionManager.spec.ts`<br>`packages/mcp/src/fork.spec.ts` | Opens the fork transport for the URL the session was created with after validating protocol, metadata endpoints, and IPv4/IPv6/NAT64 SSRF policy. |
| `packages/mcp/src/loadProjectRemappings.js` | process-fs-env | 1 | [FUZZ] | `test/fuzz/src/mcp-security.fuzz.spec.ts`<br>`packages/mcp/src/compileProject.spec.ts` | Reads `remappings.txt` and `foundry.toml` under the project root. |
| `packages/mcp/src/mineCall.js` | state-mutation | 3 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Runs inside the caller's snapshot scope: the mined call is reverted with it. |
| `packages/mcp/src/prefundReplay.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Prefunds the replay sender inside the snapshot scope that the trace reverts. |
| `packages/mcp/src/simulateBundle.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Drops pending transactions before the bundle so earlier submissions cannot change its result. |
| `packages/mcp/src/traceFallback.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Drops pending transactions before the fallback replay. |
| `packages/mcp/src/withSnapshot.js` | state-mutation | 2 | [FV] | `verify/smt/proofs/snapshot_revert_always_attempted_and_checked.smt2`<br>`packages/mcp/src/snapshotHelpers.spec.ts` | Rejects missing snapshot IDs before running work, always invokes `evm_revert`, and delivers the callback outcome only after `evm_revert` answered `true`; a failed revert always throws `SnapshotRestoreError`. |
| `packages/memory-client/src/createLightClient.js` | backend-dispatch | 1 | [TEST] | `packages/memory-client/src/createLightClient.spec.ts` | The light client is read-only: it forwards requests to the proof-verifying WASM backend. |
| `packages/node/src/NativeNode.ts` | engine-lifecycle | 1 | [ARG] | none | Type declaration of the `node:module` shape `loadNativeNode` receives. The file has no runtime code. |
| `packages/node/src/ZevmWasmOptions.ts` | engine-lifecycle | 1 | [ARG] | none | Type declaration naming `WebAssembly.Module` as an accepted source. The file has no runtime code. |
| `packages/node/src/configureEngine.js` | state-mutation | 3 | [FV] | `verify/smt/proofs/fork_configured_exactly_once.smt2`<br>`packages/node/src/configureEngine.spec.ts`<br>`packages/node/src/strictFork.spec.ts` | Each requested fork follows one initialization path. An injected backend with a requested block hash is checked without reset. Other forks use a reset or the WASM constructor. No fork is configured unless requested. |
| `packages/node/src/createConsoleLogDrain.js` | engine-lifecycle | 1 | [TEST] | `packages/node/src/lazyConsole.spec.ts` | The first nonempty console drain loads the decoder from the fixed `@tevm/utils` module. Empty drains leave it unloaded and backend output cannot select the import path. |
| `packages/node/src/createConsoleLogDrain.js` | state-mutation | 6 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.drains_at_most_once`<br>`packages/node/src/consoleLog.fuzz.spec.ts` | The method names select which requests are followed by one `tevm_drainConsoleLogs`; the drain never changes an RPC result. |
| `packages/node/src/createConsoleLogDrain.js` | untrusted-parse | 1 | [FUZZ] | `packages/node/src/consoleLog.fuzz.spec.ts` | Parses a raw request only to read its method; a parse failure means no drain. |
| `packages/node/src/createEngineRpc.js` | backend-dispatch | 2 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.closed_sends_nothing`<br>`specs/lean/engine/EngineFsmSpec.lean::Engine.rpc_batch_in_order`<br>`packages/node/src/statefulDifferential.fuzz.spec.ts` | Requests reach the backend one at a time in submission order, and never after `close`. |
| `packages/node/src/createEngineRpc.js` | untrusted-parse | 1 | [FUZZ] | `packages/node/src/createZevmEngine.backend.fuzz.spec.ts` | The JSON round trip only copies a payload for observers when `structuredClone` rejects it. |
| `packages/node/src/createLightClientBackend.js` | backend-dispatch | 1 | [TEST] | `packages/node/src/createLightClientBackend.spec.ts` | Forwards the serialized request to the light client unchanged. |
| `packages/node/src/createLightClientBackend.js` | engine-lifecycle | 1 | [FUZZ] | `test/fuzz/src/simulate-and-backends.fuzz.spec.ts`<br>`packages/node/src/createLightClientBackend.spec.ts` | Imports the browser WASM entry on demand and frees the light client on `close`. |
| `packages/node/src/createNativeBackend.js` | backend-dispatch | 2 | [FUZZ] | `packages/node/src/statefulDifferential.fuzz.spec.ts`<br>`packages/node/src/guardNulBytes.spec.ts` | Requests pass `guardNulBytes` first, so a NUL byte cannot truncate the C string the addon receives. |
| `packages/node/src/createNativeBackend.js` | engine-lifecycle | 2 | [FUZZ] | `packages/node/src/statefulDifferential.fuzz.spec.ts`<br>`packages/node/src/createNativeBackend.spec.ts` | One `NativeNode` per engine; a constructor that rejects the configuration surfaces as a thrown error. |
| `packages/node/src/createNativeBackend.js` | untrusted-parse | 2 | [TEST] | `packages/node/src/createNativeBackend.spec.ts`<br>`packages/node/src/createZevmEngine.spec.ts` | For silent or batch replies, count malformed requests and missing responses without reissuing calls or re-encoding native values. |
| `packages/node/src/createWasmBackend.js` | backend-dispatch | 2 | [TEST] | `packages/node/src/wasmBackend.spec.ts` | Forwards NUL-guarded requests to the WASM node. |
| `packages/node/src/createWasmBackend.js` | engine-lifecycle | 4 | [FUZZ] | `test/fuzz/src/simulate-and-backends.fuzz.spec.ts`<br>`packages/node/src/wasmBackend.spec.ts`<br>`packages/node/src/createWasmBackend.forward.spec.ts` | Accepts only bytes or a compiled module as the source and releases the WASM node on `close`. |
| `packages/node/src/createZevmEngine.js` | backend-dispatch | 1 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.ids_monotonic`<br>`specs/lean/transition/TransitionSpec.lean::Rpc.wrong_id_is_fault`<br>`packages/node/src/statefulDifferential.fuzz.spec.ts` | Internal requests carry strictly increasing ids, and a response to another id is a transport fault. |
| `packages/node/src/createZevmEngine.js` | engine-lifecycle | 1 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.backend_closes_at_most_once`<br>`specs/lean/engine/EngineFsmSpec.lean::Engine.close_throws_safe`<br>`specs/lean/engine/diff-fuzz.test.mjs` | The backend is closed at most once, and `close` settles the engine even when the backend throws. |
| `packages/node/src/loadNativeNode.js` | engine-lifecycle | 7 | [TEST] | `packages/node/src/loadNativeNode.spec.ts`<br>`packages/node/src/browserBundle.spec.ts` | The addon loads only in a server runtime through `createRequire` or its ESM entry; a browser bundle never references it. |
| `packages/node/src/parseRpcResponse.js` | untrusted-parse | 1 | [FV] | `specs/lean/transition/TransitionSpec.lean::Rpc.result_sound`<br>`verify/smt/proofs/rpc_response_outcomes_partition.smt2`<br>`specs/lean/transition/diff-fuzz.test.mjs` | A result is returned only from a 2.0 object that answers this request's id with `result` and no `error`. |
| `packages/node/src/resolveEngineOptions.js` | engine-lifecycle | 1 | [FV] | `verify/smt/proofs/engine_options_safe_integer_gate.smt2`<br>`packages/node/src/resolveEngineOptions.spec.ts` | The match is the `wasm` type error text. Options are validated before any backend is constructed. |
| `packages/node/src/selectEngineBackend.js` | engine-lifecycle | 1 | [FV] | `verify/smt/proofs/backend_selection_total_and_exclusive.smt2`<br>`verify/smt/proofs/disk_options_never_reach_wasm.smt2`<br>`verify/smt/proofs/synchronous_dispatch_requires_local_native.smt2`<br>`packages/node/src/selectEngineBackend.spec.ts` | Selection takes one route or rejects the options before loading. Disk options exclude WASM. Synchronous dispatch requires a local in-memory native route. |
| `packages/node/src/startRpcObservation.js` | untrusted-parse | 1 | [TEST] | `packages/node/src/rpcComplete.spec.ts` | Only a subscribed raw dispatch parses its reply for telemetry. Malformed replies yield a fixed outcome and pass through unchanged. No parsed fields enter the event. |
| `packages/server/src/createHttpHandler.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/createHttpHandler.spec.ts` | The validated request body is forwarded as one raw RPC payload. |
| `packages/server/src/createHttpHandler.js` | untrusted-parse | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`test/fuzz/jazzer/request-body.fuzz.mjs` | A body that is not JSON gets a `-32700` response and never reaches the engine. |
| `packages/server/src/createIpcServer.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/jazzer/ipc-framing.fuzz.mjs`<br>`test/fuzz/src/server-protocol.fuzz.spec.ts` | Each complete frame is dispatched once, in arrival order. |
| `packages/server/src/createIpcServer.js` | network | 1 | [FUZZ] | `test/fuzz/jazzer/ipc-framing.fuzz.mjs` | Listens on the socket path the caller passes. |
| `packages/server/src/createIpcServer.js` | untrusted-parse | 1 | [FV] | `specs/lean/host/HostSpec.lean::Framing.feed_chunks`<br>`specs/lean/host/diff-fuzz.test.mjs` | Framing a chunked stream yields the same frames as framing the whole input. |
| `packages/server/src/createServer.js` | network | 1 | [TEST] | `packages/server/src/nativeServer.spec.ts` | Creates the HTTP server; the caller chooses the listen address. |
| `packages/server/src/createWebSocketServer.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/nativeServer.spec.ts` | Each message is dispatched through the shared RPC connection. |
| `packages/server/src/createWebSocketServer.js` | network | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/nativeServer.spec.ts` | Attaches a WebSocket server to the HTTP server the caller owns. |
| `packages/server/src/internal/createRpcConnection.js` | backend-dispatch | 3 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/internal/createRpcConnection.spec.ts` | Subscription requests are handled here; every other payload is forwarded unchanged. |
| `packages/server/src/internal/createRpcConnection.js` | untrusted-parse | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/internal/createRpcConnection.spec.ts`<br>`packages/server/test/historicalPrecision.generated.test.mjs` | JSON.parse validates the incoming message. Mixed batches and native replies use parseLossless to preserve numeric tokens. Invalid JSON returns a parse error and leaves the connection open. |
| `packages/server/src/internal/getRequestBody.js` | untrusted-parse | 2 | [FV] | `verify/smt/proofs/request_body_received_monotone.smt2`<br>`verify/smt/proofs/request_body_split_surrogate_exact.smt2`<br>`test/fuzz/jazzer/request-body.fuzz.mjs` | The byte count is exact for split surrogate pairs and strictly grows, so a body over `maxBodySize` is always rejected. |
| `packages/server/src/internal/subscriptionHelpers.js` | untrusted-parse | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/internal/createRpcConnection.spec.ts` | Re-serializes structured error `data` through JSON so BigInt or cyclic values never escape a subscription error frame. |
| `packages/utils/src/decodeHardhatConsoleLog.js` | untrusted-parse | 1 | [FV] | `specs/lean/host/HostSpec.lean::ConsoleFmt.expand_plain`<br>`specs/lean/host/diff-fuzz.test.mjs` | Decodes ABI bytes the engine emitted; malformed input returns no log instead of throwing. |
| `tevm/cli.js` | engine-lifecycle | 1 | [TEST] | `cli/src/tests/cli-integration.spec.ts` | Thin bin launcher that imports `@tevm/cli` and writes a clean stderr error with exit code 1 if loading fails. |

## Updating this file

1. Run `python3 scripts/check-safety-audit.py --scaffold` to print a row for each unaudited site.
2. State the invariant, attach evidence, and claim the strongest tier that evidence supports.
3. Run `python3 scripts/check-safety-audit.py`. It exits non-zero on an unaudited site, a stale row, a changed occurrence count, a missing evidence file or theorem, or a tier without matching evidence.

A changed count means the code at that site changed. Re-read the site before you update the number.
