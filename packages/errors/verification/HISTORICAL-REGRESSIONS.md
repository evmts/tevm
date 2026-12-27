# Error diagnostics

| Fix          | Runtime checks                                                                                                                          | Lean model                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 6006ae8fddab | 512 seeded native error types with empty and nonempty messages, explicit details, HTTP serialization and a construction benchmark       | Detail precedence, empty override and fallback               |
| 421f2f11fac2 | 32 wrapper depths with conflicting documentation, signed bigint boundaries through 256 bits, HTTP serialization and a wrapper benchmark | Complete documentation origin preserved at any wrapper depth |

Run these commands from `packages/errors` with the workspace dependencies installed.

```sh
pnpm exec vitest run --no-file-parallelism --coverage
pnpm exec vitest bench --run historicalDiagnostics
pnpm exec tsc --noEmit
lean -DwarningAsError=true verification/HistoricalDiagnostics.lean
```

The HTTP test sends an error through a local Node server and reads it with
fetch. It checks the RPC code, nested decimal strings and documentation
origin. It does not start an EVM or exercise the TEVM RPC server.

The Lean model assumes a native Error with a nonempty error type or a
wrapper around a complete documentation link. It proves precedence and
preservation in that model. JavaScript execution, bigint conversion and
the wire representation are checked by the runtime tests.
