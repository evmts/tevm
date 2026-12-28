# Lean reference models

Five Lake projects build executable models. A sixth checks their proofs.
Lean establishes properties of the models. The differential tests compare
selected inputs and traces with the implementations. Passing those tests
does not establish equivalence for every input.

## Build and audit

Run commands from the TEVM repository root. For the proof build you need
Bash, Python 3 and Lake on `PATH`. Each project pins Lean 4.35.0 in
`lean-toolchain`. Elan can select that release automatically. The Node test
uses Node 24.22.3 from `.nvmrc`. These checks need no workspace install,
native addon or RPC endpoint.

```sh
bash scripts/verify/run-gates.sh lean
node --test specs/lean/audit/audit.test.mjs
```

The first command checks toolchain consistency, forbidden constructs and
audit imports, then builds all six projects. Look for six zero-warning
builds. `artifacts/verify/lean.json` counts theorem declarations in source.
The audit logs count theorem constants after elaboration, so the totals can
differ. The Node test builds the audit and checks all five namespace names.

To iterate on one model, run `(cd specs/lean/host && lake build)` with
the relevant directory in place of `host`. Rerun the audit after changing
a theorem.

## Choose a target

[PACKAGE.ts](PACKAGE.ts) groups these tests in `//specs/lean:check`.

| Target | Scope |
| --- | --- |
| [engine](engine/EngineFsmSpec.lean) | Engine lifecycle, request IDs, console draining, snapshots and reverts. Only the injected backend exposes internal call and close counts. |
| [host](host/HostSpec.lean) | JSON-RPC framing, Hardhat console formatting and package version rules. The oracle leaves some floating-point rounding cases undecided. Remappings have a Lean model here and no local comparison since the implementation moved to `evmts/tevm-bundler`. |
| [primitives](primitives/PrimitivesSpec.lean) | Fee conversions, precompile dispatch, quantity and data codecs, and checked integer arithmetic. The harness distinguishes installed Voltaire behavior from the proposed conversion patch. |
| [protocol](protocol/ProtocolSpec.lean) | Leading-zero counts and ModExp gas, plus transaction gas caps on ZEVM and block size limits, blob fees and schedules on Voltaire. |
| [transition](transition/TransitionSpec.lean) | Block poller replay, RPC result classification and storage rollback with simulated backend failures. |
| [audit](audit/Audit.lean) | Checks theorem dependencies in each namespace. [AuditProof.lean](audit/AuditProof.lean) permits only `propext`, `Classical.choice` and `Quot.sound`. |

## Compare against implementations

In an installed workspace, these two JavaScript comparisons run without
the native addon. `host` imports `viem` and TypeScript. `transition` needs
the built `@tevm/errors` package. Leave `LEAN_SKIP_BUILD` unset so the
[harness](oracle.mjs) rebuilds edited models.

```sh
node --test specs/lean/host/diff-fuzz.test.mjs
node --test specs/lean/transition/diff-fuzz.test.mjs
```

For all five comparisons, follow the [workspace setup](../../CONTRIBUTING.md)
with pnpm 10.33.4, pinned `vendor/flows` and the
[native sibling revisions](../../factory/native-dependencies.json).
`engine`, `primitives` and `protocol` require the ZEVM addon. The last two
also need Voltaire at `../voltaire` or an absolute `VOLTAIRE_DIR`.
`protocol` reads TypeScript source and `primitives` reads built files.
The gate can install dependencies and build missing output in that checkout.

```sh
pnpm exec nx run-many --target=build:dist --projects=@tevm/node,@tevm/actions,@tevm/memory-client
bash scripts/verify/run-gates.sh lean-fuzz
```
