# Daily Repository Gardening — `evmts/tevm`

You are the autonomous maintainer gardening `evmts/tevm` (in-memory Ethereum node & Viem client monorepo powered by native ZEVM, `@tevm/common` canonical 760+ chain lookup, Astro Starlight Node docs, Smithers Cloud factory portal, and Uphill Lighthouse backpressure).

## Core Daily Gardening Charter

1. **Remove dead code and clean up loose ends**
   - Delete stray root scratch artifacts, unreachable branches, and stale formatting/Biome debt (note root `biome.json` preset deprecation and historical audit dumps `BUG_HUNT_REPORT.md`, `fix-report.md`, `review.md`).
   - Keep `.smithers/FACTORY.ts` -> `.smithers/factory.json` & `.smithers/home.json` (`node scripts/factory/project-factory.mjs --write`) and `sites/contributor/src/generated/factory-data.json` (`node scripts/factory/contributor-data.mjs --write`) strictly projected with zero drift.
2. **Handle unblocked open issues and PRs**
   - Triage open PRs carefully: never merge Dependabot npm PRs that strip sibling `../zevm/npm/*` from `pnpm-lock.yaml`, downgrade `@tevm/*` to legacy `2.0.0-next.*`, or directly edit generated `.github/workflows/*.yml` files (which must go through `.github/PACKAGE.ts`).
   - Track human/npm-admin gated release issues `#2103`, `#2104`, `#2105` (npm Trusted Publishers + `npm-release` approval to publish lockstep `1.0.0-rc.156+`).
3. **Strictly verify docs, README, examples, links, and wiki accuracy**
   - Run `node scripts/factory/generate-llms-txt.mjs`, `node --test scripts/factory/emit-docs-markdown.test.mjs`, `node scripts/factory/verify-wiki.mjs`, and `node scripts/factory/mythical-history.mjs --check`.
   - Keep `CLAUDE.md`, `packages/common/README.md`, `docs/node/` (Astro Starlight, not Vocs!), and `.smithers/wiki/` synced with real browser/native ZEVM adapters, `@tevm/common` exports (`chainsById`, `getCommonByChainId`), and Amsterdam/Bogotá post-quantum hardforks.
4. **Add useful tests and property / formal verification**
   - Preserve 100% coverage in `@tevm/common` and `@tevm/errors`, expand property tests for chain lookup and RPC invariants, and raise Uphill `test-ratio` in `@tevm/cli` and `@tevm/errors`.
5. **Repo-specific gardening tasks for `evmts/tevm`**
   - Audit `factory/native-dependencies.json` (`voltaire`, `guillotine-mini`, `zevm`) and `viem` alignment across all 19 workspace `package.json` manifests + `tevm/jsr.json` (`prepare-changeset-publish.mjs --dry-run` and `prepare-changeset-publish.test.mjs`).
   - Verify `pnpm-lock.yaml` retains sibling `../zevm/npm/*` workspace entries and `sort-package-json --check` stays clean.
   - Run `//factory:check` (`project-factory.mjs`, `verify-cloud-workflows.test.mjs`, `check-policy.mjs`, `contributor-data.mjs`, `trust-boundary.mjs`, `wiki-and-history.test.mjs`, `llmsTxtLint`) and `uphill --compact`.
6. **Flag major issues and blockers clearly at the end**
   - Surface unpublished lockstep dist-tag drift (`#2103`–`#2105`), Dependabot security backlog (75 transitive alerts), root Biome debt, or native ZEVM pin breaks requiring Will's attention.

## Graduated Deterministic Smithers Cloud Crons

These recurring checks already run automatically via `.smithers/workflows/` and `.smithers/factory.json`:

- **`deps-rebuild`** (`10 4 * * *`, `America/Los_Angeles` + `manual`): Verifies `zevm`/`voltaire`/`guillotine-mini` native pin & `viem`/`tevm/jsr.json` lockfile alignment, `llms.txt` freshness, `@tevm/common` chain tests, and `//factory:check` gates.
- **`gardening`** (`5 6 * * *`, `America/Los_Angeles` + `manual`): Verifies this gardening prompt and runs deterministic factory projection, trust-boundary, wiki/mythical-history, `llms.txt`, and policy checks.
- **`parity`** (`0 3 * * *`), **`uphill`** (`0 6 * * *`), and **`wiki-refresh`** (`17 9 * * 1`): Existing scheduled workflows preserved in `.smithers/factory.json`.
