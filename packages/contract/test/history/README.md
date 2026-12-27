# Historical contract replay fixtures

These fixtures come from supplied canonical commit diffs. They are test inputs,
not replacement production modules. `provenance.json` records full revisions,
original paths, sides, scopes and SHA-256 hashes; the conventional Vitest replay
suite checks every hash before exercising historical and current behavior.

- `ca2e4c3a334c89573a8e242228e0fbe87590cf97`: complete old/new files from
  contiguous hunks beginning at line one. The shared function factory exists
  only on the new side. The contract imports the matching side's factories.
- `23bb9d3b551b0bf08668f1c3bb4f4a8a782eddf9`: complete old/new write factories.
  Its read-factory hunk is only a prefix and is deliberately not reconstructed.
- `826c7fadb3d319da91eb11098aaefc293cd1d6c8`: exact old/new creator bodies;
  explicit wrappers supply the enclosing factory variables. Missing factory
  tails and documentation context are not reconstructed. These are hunk replays.
- `9cff1bbb1a5d87eadff5b01b288e5f46732f7c71`: exact old/new ABI-resolution
  statements with explicit wrappers. These are also hunk replays.

Historical formatting, comments and historical bugs are intentionally retained.
Do not apply automated formatting or production-source lint fixes to these
fixtures: this would invalidate provenance. Production dependencies are resolved
through the normal test environment; this is not a claim to recreate historical
lockfiles, errors packages, compilers or execution environments.

The event-type and diagnostic tests separately identify their narrow removed
operands. No complete historical-module claim is made for those tests.

Two earlier revisions use original Git history directly.

- `da8dec29359c168538ea68dfd4f18b306f9bce66` lived under `packages/core`. Each
  read, write and event fixture redirects the runtime `formatAbi` import to
  the current utility re-export. The provenance test checks the stored bytes
  and restores that one path before comparing the original Git blob ID.
- `f2d4ac43dab0c5affe994985851639438cb05911` was titled “Deprecate tevm_script”.
  Its complete old and new read/write factories isolate the inverted read
  guards and missing runtime code on write actions.

These replays use current dependencies. Current function actions take explicit
`code` while deployment and event metadata retain creation bytecode. The Lean
projection laws relate field presence across these APIs. They assume explicit
runtime code equal to the historical deployed bytecode. Actual byte values and
storage effects are checked separately by the seeded and EVM tests.

- `3af1827637ef43d351398578e8cfbbd825dbb98d` added deployed bytecode to
  the three factories. The earlier side matches the stored new side of #682.
- `31c5f2654137c521bc0f3e66956de69a0a7a1c88` forwarded deployed bytecode
  through the wrapper. Both wrapper fixtures use the same #690 leaf factories
  and a type-only substitute for the retired EvmtsContract declaration.
  As with #682, the provenance test reverses the import changes before
  verifying the original blob IDs. Retired type declarations are out of scope.
