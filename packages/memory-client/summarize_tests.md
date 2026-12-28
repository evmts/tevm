# Memory client tests

From the repository root, run `pnpm --filter @tevm/memory-client test:coverage` and `pnpm --filter @tevm/memory-client typecheck` after [workspace setup](../../CONTRIBUTING.md#quick-start).

| Suite                                           | What it verifies                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [Native client](src/nativeClient.spec.ts)       | Local state, ABI calls, mining, transaction receipts, engine injection and chain metadata        |
| [Light client](src/createLightClient.spec.ts)   | Initial sync, queued requests, error propagation and closing a backend once                      |
| [Full client](src/createFullClient.spec.ts)     | Data directory validation, storage defaults, RPC forwarding and cleanup with an injected backend |
| [Property tests](src/memoryClient.fuzz.spec.ts) | RPC quantities, storage, overrides, snapshots, state restoration and viem chain definitions      |
| [WebAssembly client](src/wasmClient.spec.ts)    | Local execution against a compiled ZEVM module when available                                    |
| [Type checks](src/nativeClient.typecheck.ts)    | ABI inference and typed results for contract calls, token balance changes and simulations        |

The WebAssembly suite looks for `ZEVM_WASM_PATH` or a compatible module in the sibling ZEVM checkout. It skips when no compatible module is available. The light-client tests use local backends and input validation. They do not require a live beacon or execution endpoint.
