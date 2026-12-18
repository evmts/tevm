# TEVM safety audit

TEVM's JavaScript is a host over the native ZEVM engine. It has no allocator and no `unsafe` code, so this audit covers the boundaries where the host can corrupt state, leak a native handle, or act on untrusted input. Every boundary site in the shipped sources has one row below, and `scripts/check-safety-audit.py` fails CI when the sources and the rows disagree.

## What is audited

The linter scans every runtime source file under `packages/*/src`, `extensions/*/src`, and `tevm/` (tests, fixtures, benchmarks, generated contract artifacts, and `.d.ts` files excluded) for these categories:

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
| `packages/actions/src/applyStateOverride.js` | state-mutation | 4 | [TEST] | `packages/actions/src/tevmSimulate.spec.ts` | Overrides are written only by `simulateWithSnapshot`, inside the `withSnapshot` scope that reverts them. |
| `packages/actions/src/getMinedReceipt.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts`<br>`packages/actions/src/tevmSimulate.spec.ts` | Only a missing receipt triggers one `evm_mine`. If the transaction is still pending, the helper reports its hash and throws. |
| `packages/actions/src/simulateWithSnapshot.js` | state-mutation | 3 | [TEST] | `packages/actions/src/tevmSimulate.spec.ts` | Only successful preflights submit a transaction inside the reverted snapshot. Impersonation starts only for a non-managed sender and stops in `finally`. |
| `packages/actions/src/tevmCall.js` | state-mutation | 1 | [FUZZ] | `packages/memory-client/src/memoryClient.fuzz.spec.ts`<br>`test/fuzz/src/evm-state-machine.fuzz.spec.ts`<br>`packages/actions/src/nativeActions.spec.ts` | Submission requires `addToMempool` or `addToBlockchain`. Only `addToBlockchain` waits for a receipt through `getMinedReceipt`. Plain calls use `eth_call`. |
| `packages/actions/src/tevmDeal.js` | state-mutation | 1 | [TEST] | `packages/actions/src/tevmDeal.spec.ts` | Native deals call `anvil_setBalance` once. ERC-20 deals write through `withStorageRollback` and verify `balanceOf` before returning. |
| `packages/actions/src/tevmDumpState.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | `anvil_dumpState` reads state; it matches the mutation pattern by its namespace only. |
| `packages/actions/src/tevmLoadState.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | Replaces state with a caller-supplied dump; the native engine validates the dump format. |
| `packages/actions/src/tevmMine.js` | state-mutation | 1 | [TEST] | `packages/actions/src/nativeActions.spec.ts` | Mines the requested number of blocks through one `anvil_mine` request. |
| `packages/actions/src/tevmSetAccount.js` | state-mutation | 4 | [FUZZ] | `test/fuzz/src/abi-memory-client.fuzz.spec.ts`<br>`packages/actions/src/nativeActions.spec.ts` | Each provided field maps to one native setter; omitted fields send nothing. |
| `packages/actions/src/withSnapshot.js` | state-mutation | 2 | [FV] | `verify/smt/proofs/snapshot_revert_always_attempted_and_checked.smt2`<br>`packages/actions/src/tevmSimulate.spec.ts` | The callback outcome is delivered only after `evm_revert` answered `true`; a failed revert always throws. |
| `packages/actions/src/withStorageRollback.js` | state-mutation | 1 | [FV] | `specs/lean/transition/TransitionSpec.lean::Rollback.original_exit_restores`<br>`verify/smt/proofs/storage_rollback_original_exit_restores.smt2`<br>`specs/lean/transition/diff-fuzz.test.mjs` | When the callback's own error is rethrown the slot holds the saved word; otherwise an `AggregateError` reports the failed restore. |
| `packages/http-client/src/createHttpClient.js` | network | 1 | [TEST] | `packages/http-client/src/createHttpClient.spec.ts` | Opens a viem HTTP transport to the URL the caller passes; no URL is derived from request data. |
| `packages/jsonrpc/src/createJsonRpcFetcher.js` | untrusted-parse | 1 | [FUZZ] | `packages/jsonrpc/src/jsonrpc.fuzz.spec.ts`<br>`test/fuzz/jazzer/jsonrpc-fetcher.fuzz.mjs` | Error `data` is re-serialized through JSON so a BigInt or cyclic value cannot escape; failure yields no `data`. |
| `packages/mcp/src/agentTools.js` | state-mutation | 4 | [TEST] | `packages/mcp/src/agentTools.spec.ts`<br>`test/fuzz/src/mcp.fuzz.spec.ts` | Impersonation and snapshot tools forward one request each for the session the caller names. |
| `packages/mcp/src/compileSolidity.js` | untrusted-parse | 1 | [TEST] | `packages/mcp/src/compileProject.spec.ts` | Parses the JSON the pinned solc build returns for input this process built. |
| `packages/mcp/src/createImportResolver.js` | process-fs-env | 1 | [TEST] | `packages/mcp/src/compileProject.spec.ts` | Reads Solidity imports resolved against the project root and its remappings. |
| `packages/mcp/src/createSessionManager.js` | network | 1 | [TEST] | `packages/mcp/src/createSessionManager.spec.ts`<br>`packages/mcp/src/fork.spec.ts` | Opens the fork transport for the URL the session was created with. |
| `packages/mcp/src/dealErc20.js` | state-mutation | 3 | [TEST] | `packages/mcp/src/agentTools.spec.ts` | Writes the balance slot, verifies `balanceOf`, and restores the saved word when verification fails. |
| `packages/mcp/src/loadProjectRemappings.js` | process-fs-env | 1 | [TEST] | `packages/mcp/src/compileProject.spec.ts` | Reads `remappings.txt` and `foundry.toml` under the project root. |
| `packages/mcp/src/mineCall.js` | state-mutation | 3 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Runs inside the caller's snapshot scope: the mined call is reverted with it. |
| `packages/mcp/src/prefundReplay.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Prefunds the replay sender inside the snapshot scope that the trace reverts. |
| `packages/mcp/src/simulateBundle.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Drops pending transactions before the bundle so earlier submissions cannot change its result. |
| `packages/mcp/src/traceFallback.js` | state-mutation | 1 | [TEST] | `packages/mcp/src/simulateAndTrace.spec.ts` | Drops pending transactions before the fallback replay. |
| `packages/mcp/src/withSnapshot.js` | state-mutation | 2 | [TEST] | `packages/mcp/src/snapshotHelpers.spec.ts` | Reverts the snapshot after the callback, on success and on failure. |
| `packages/memory-client/src/createLightClient.js` | backend-dispatch | 1 | [TEST] | `packages/memory-client/src/createLightClient.spec.ts` | The light client is read-only: it forwards requests to the proof-verifying WASM backend. |
| `packages/node/src/NativeNode.ts` | engine-lifecycle | 1 | [ARG] | none | Type declaration of the `node:module` shape `loadNativeNode` receives. The file has no runtime code. |
| `packages/node/src/ZevmWasmOptions.ts` | engine-lifecycle | 1 | [ARG] | none | Type declaration naming `WebAssembly.Module` as an accepted source. The file has no runtime code. |
| `packages/node/src/configureEngine.js` | state-mutation | 3 | [FV] | `verify/smt/proofs/fork_configured_exactly_once.smt2`<br>`packages/node/src/configureEngine.spec.ts` | A requested fork is applied exactly once: by `anvil_reset` here or by the WASM backend, never both and never unasked. |
| `packages/node/src/createConsoleLogDrain.js` | state-mutation | 3 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.drains_at_most_once`<br>`packages/node/src/consoleLog.fuzz.spec.ts` | The method names select which requests are followed by one `tevm_drainConsoleLogs`; the drain never changes an RPC result. |
| `packages/node/src/createConsoleLogDrain.js` | untrusted-parse | 1 | [FUZZ] | `packages/node/src/consoleLog.fuzz.spec.ts` | Parses a raw request only to read its method; a parse failure means no drain. |
| `packages/node/src/createEngineRpc.js` | backend-dispatch | 2 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.closed_sends_nothing`<br>`specs/lean/engine/EngineFsmSpec.lean::Engine.rpc_batch_in_order`<br>`packages/node/src/statefulDifferential.fuzz.spec.ts` | Requests reach the backend one at a time in submission order, and never after `close`. |
| `packages/node/src/createEngineRpc.js` | untrusted-parse | 1 | [FUZZ] | `packages/node/src/createZevmEngine.backend.fuzz.spec.ts` | The JSON round trip only copies a payload for observers when `structuredClone` rejects it. |
| `packages/node/src/createLightClientBackend.js` | backend-dispatch | 1 | [TEST] | `packages/node/src/createLightClientBackend.spec.ts` | Forwards the serialized request to the light client unchanged. |
| `packages/node/src/createLightClientBackend.js` | engine-lifecycle | 1 | [TEST] | `packages/node/src/createLightClientBackend.spec.ts` | Imports the browser WASM entry on demand and frees the light client on `close`. |
| `packages/node/src/createNativeBackend.js` | backend-dispatch | 1 | [FUZZ] | `packages/node/src/statefulDifferential.fuzz.spec.ts`<br>`packages/node/src/guardNulBytes.spec.ts` | Requests pass `guardNulBytes` first, so a NUL byte cannot truncate the C string the addon receives. |
| `packages/node/src/createNativeBackend.js` | engine-lifecycle | 2 | [FUZZ] | `packages/node/src/statefulDifferential.fuzz.spec.ts`<br>`packages/node/src/createNativeBackend.spec.ts` | One `NativeNode` per engine; a constructor that rejects the configuration surfaces as a thrown error. |
| `packages/node/src/createWasmBackend.js` | backend-dispatch | 2 | [TEST] | `packages/node/src/wasmBackend.spec.ts` | Forwards NUL-guarded requests to the WASM node. |
| `packages/node/src/createWasmBackend.js` | engine-lifecycle | 5 | [TEST] | `packages/node/src/wasmBackend.spec.ts`<br>`packages/node/src/createWasmBackend.forward.spec.ts` | Accepts only bytes or a compiled module as the source and releases the WASM node on `close`. When capabilities are absent, only the exact manifest version `0.2.0` enables the known constructor options. |
| `packages/node/src/createZevmEngine.js` | backend-dispatch | 1 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.ids_monotonic`<br>`specs/lean/transition/TransitionSpec.lean::Rpc.wrong_id_is_fault`<br>`packages/node/src/statefulDifferential.fuzz.spec.ts` | Internal requests carry strictly increasing ids, and a response to another id is a transport fault. |
| `packages/node/src/createZevmEngine.js` | engine-lifecycle | 1 | [FV] | `specs/lean/engine/EngineFsmSpec.lean::Engine.backend_closes_at_most_once`<br>`specs/lean/engine/EngineFsmSpec.lean::Engine.close_throws_safe`<br>`specs/lean/engine/diff-fuzz.test.mjs` | The backend is closed at most once, and `close` settles the engine even when the backend throws. |
| `packages/node/src/loadNativeNode.js` | engine-lifecycle | 7 | [TEST] | `packages/node/src/loadNativeNode.spec.ts`<br>`packages/node/src/browserBundle.spec.ts` | The addon loads only in a server runtime through `createRequire` or its ESM entry; a browser bundle never references it. |
| `packages/node/src/parseRpcResponse.js` | untrusted-parse | 1 | [FV] | `specs/lean/transition/TransitionSpec.lean::Rpc.result_sound`<br>`verify/smt/proofs/rpc_response_outcomes_partition.smt2`<br>`specs/lean/transition/diff-fuzz.test.mjs` | A result is returned only from a 2.0 object that answers this request's id with `result` and no `error`. |
| `packages/node/src/resolveEngineOptions.js` | engine-lifecycle | 1 | [FV] | `verify/smt/proofs/engine_options_safe_integer_gate.smt2`<br>`packages/node/src/resolveEngineOptions.spec.ts` | The match is the `wasm` type error text. Options are validated before any backend is constructed. |
| `packages/node/src/selectEngineBackend.js` | engine-lifecycle | 1 | [FV] | `verify/smt/proofs/backend_selection_total_and_exclusive.smt2`<br>`verify/smt/proofs/disk_options_never_reach_wasm.smt2`<br>`packages/node/src/selectEngineBackend.spec.ts` | Exactly one backend is selected or the call throws; disk options never select in-memory WASM. |
| `packages/server/src/createHttpHandler.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/createHttpHandler.spec.ts` | The validated request body is forwarded as one raw RPC payload. |
| `packages/server/src/createHttpHandler.js` | untrusted-parse | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`test/fuzz/jazzer/request-body.fuzz.mjs` | A body that is not JSON gets a `-32700` response and never reaches the engine. |
| `packages/server/src/createIpcServer.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/jazzer/ipc-framing.fuzz.mjs`<br>`test/fuzz/src/server-protocol.fuzz.spec.ts` | Each complete frame is dispatched once, in arrival order. |
| `packages/server/src/createIpcServer.js` | network | 1 | [FUZZ] | `test/fuzz/jazzer/ipc-framing.fuzz.mjs` | Listens on the socket path the caller passes. |
| `packages/server/src/createIpcServer.js` | untrusted-parse | 1 | [FV] | `specs/lean/host/HostSpec.lean::Framing.feed_chunks`<br>`specs/lean/host/diff-fuzz.test.mjs` | Framing a chunked stream yields the same frames as framing the whole input. |
| `packages/server/src/createServer.js` | network | 1 | [TEST] | `packages/server/src/nativeServer.spec.ts` | Creates the HTTP server; the caller chooses the listen address. |
| `packages/server/src/createWebSocketServer.js` | backend-dispatch | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/nativeServer.spec.ts` | Each message is dispatched through the shared RPC connection. |
| `packages/server/src/createWebSocketServer.js` | network | 1 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/nativeServer.spec.ts` | Attaches a WebSocket server to the HTTP server the caller owns. |
| `packages/server/src/internal/createRpcConnection.js` | backend-dispatch | 2 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/internal/createRpcConnection.spec.ts` | Subscription requests are handled here; every other payload is forwarded unchanged. |
| `packages/server/src/internal/createRpcConnection.js` | untrusted-parse | 2 | [FUZZ] | `test/fuzz/src/server-protocol.fuzz.spec.ts`<br>`packages/server/src/internal/createRpcConnection.spec.ts` | A message that is not JSON gets a parse error response; the connection stays open. |
| `packages/server/src/internal/getRequestBody.js` | untrusted-parse | 2 | [FV] | `verify/smt/proofs/request_body_received_monotone.smt2`<br>`verify/smt/proofs/request_body_split_surrogate_exact.smt2`<br>`test/fuzz/jazzer/request-body.fuzz.mjs` | The byte count is exact for split surrogate pairs and strictly grows, so a body over `maxBodySize` is always rejected. |
| `packages/utils/src/decodeHardhatConsoleLog.js` | untrusted-parse | 1 | [FV] | `specs/lean/host/HostSpec.lean::ConsoleFmt.expand_plain`<br>`specs/lean/host/diff-fuzz.test.mjs` | Decodes ABI bytes the engine emitted; malformed input returns no log instead of throwing. |

## Updating this file

1. Run `python3 scripts/check-safety-audit.py --scaffold` to print a row for each unaudited site.
2. State the invariant, attach evidence, and claim the strongest tier that evidence supports.
3. Run `python3 scripts/check-safety-audit.py`. It exits non-zero on an unaudited site, a stale row, a changed occurrence count, a missing evidence file or theorem, or a tier without matching evidence.

A changed count means the code at that site changed. Re-read the site before you update the number.
