# Historical release guards

The suites use temporary manifests and fixture executables for publish operations.
They require no registry access. Run from the repository root in isolation with
Node 24.22 or later and the Lean toolchain pinned by the engine.

```sh
node --test --test-concurrency=1 scripts/test-support/release-history/*.test.mjs
ELAN_TOOLCHAIN="$(cat specs/lean/engine/lean-toolchain)" node scripts/test-support/release-history/proof.mjs
```

Production imports reach `scripts/prepare-changeset-publish.mjs`,
`publish-registry-integrity.mjs`, `publish-changeset-layers.mjs`,
`publish-changesets.sh`, `pnpm-publish-wrapper/pnpm`, `publish-jsr.js`, `verify-published-zevm.mjs`,
`factory/consumer-versions.mjs`, `factory/verify-publish-smoke.mjs`, and
`factory/lib.mjs`. The JSR entrypoint and its import closure are copied byte for
byte into the fixture because it writes relative to import.meta.url. All other
entrypoints reference the actual source path and receive a fixture cwd.

`no-typescript.mjs` only permits loading noncompiler guard functions from modules
that also import TypeScript. Any compiler property access throws. It provides no
compiler functionality. No compiler-backed export-analysis coverage is claimed.

`ReleaseInvariants.lean` proves abstract release specifications, **not** compiler
or JavaScript equivalence, hash properties, npm/Yarn correctness, storage
atomicity, or live registry consistency. Tests connect the specifications to
production behavior through independent oracles and explicit negative controls.

The comprehensive layer oracle exhausts all 4096 directed graphs without
self-edges on four nodes. Other deterministic generated cases cover immutable
registry fields, tarball byte changes, optional closures and semver ranges.
Operation-count tests cover registry batching, closure deduplication/bounds,
changeset batching and cached lookups. They are not throughput benchmarks.

The bridge audits the axioms of eight theorems and kernel-checks every
distinct consumer and dependency rank pair seen in 543 production plans.
The graph test separately checks rejected graphs by transitive closure.
The other theorems concern the abstract model only.
