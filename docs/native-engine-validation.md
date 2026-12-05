# Native engine validation for TEVM 2.0

This page records the GA preparation checks run on December 5, 2026. It covers
the local facade, CLI, errors package, migration tooling, and Changesets plan.
The Changesets publish script builds packages, checks distribution files and
registry metadata, and smoke-tests the published ZEVM package. Full native
hardfork and Hive qualification still requires separate conformance runs.

## Local release checks

| Check | Result |
| --- | --- |
| `pnpm --dir tevm run generate:dist` and `pnpm --dir tevm run generate:types` | All 11 runtime and declaration entry points built against workspace packages in an isolated checkout. |
| `node --test scripts/codemod/v1-to-v2.test.mjs` | 21 tests passed, covering binding-aware rewrites, migration warnings, dry-run, writes, and repeat runs. |
| `pnpm release:verify` | Dry-run validated 17 publishable packages and 760 viem chains. |
| `pnpm --dir cli run build:app` | The CLI built successfully with the workspace package declarations. |
| `pnpm --dir cli exec vitest run --coverage` | 84 tests passed, including subprocess exit codes, canonical 700+ chain resolution, project-local compiler resolution, wizard shortcuts, native sessions, and external RPC cases. |
| `pnpm --dir packages/errors exec vitest run --coverage` | 203 tests passed at 99.18% line coverage. |
| `node scripts/verify-published-zevm.mjs` | Published `@evmts/zevm@0.2.0` passed native (sync + `rpcAsync`), browser fork WASM, and light-client WASM checks in an isolated npm installation. |
| `pnpm release:verify:test` | 51 tests passed, including publish preparation, restoration, and signal handling. |
| Changesets GA cut | Versioned 17 public TEVM manifests and the JSR manifest at `2.0.0`, pinned to `@evmts/zevm@0.2.0`. |

The scratch version test starts from a local stable `1.0.0` baseline because
Changesets promotes `1.0.0-rc.156` to `1.0.0` on a direct major bump. The GA
version commit must include the package manifests, changelogs, JSR metadata,
eval dependency updates, core-site verification updates, and workspace lockfile
together. See the [Changesets instructions](../.changeset/README.md).

Native dependency revisions and supported platforms are recorded in
[the factory native pins](../factory/native-dependencies.json). For runtime and
API migration details, see the [native engine migration](native-engine-migration.md)
and the [TEVM 2.0 guide](node/src/content/docs/guides/migration.mdx).
