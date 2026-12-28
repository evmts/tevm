# Testing the registry examples

Use Node.js 24.22.3, npm 11, pnpm 10.33.4 and Yarn 4.19.0 on Linux. Run these commands from the repository root.

```sh
node --test scripts/factory/registry-consumers.test.mjs
node scripts/factory/registry-consumers.mjs legacy
node scripts/factory/registry-consumers.mjs latest
node scripts/factory/registry-consumers.mjs voltaire
```

Each command replaces `registry-consumers.json` with the stage, resolved dependency versions and first failure for each clean install. Running without an argument checks all three modes. Any failure exits nonzero. The daily [registry workflow](../.github/workflows/registry-consumers.yml) uses `monitor` mode and uploads the combined report whenever one is available, including after a failed check. If setup or tests fail before a report is created, the upload step only warns. It warns on the known missing `ekta` and `EOFContainer` exports for the current 1.x tag and unresolved Node builtins in the Voltaire 0.7.0 browser bundle. A failure in the supported example or a new failure in the other probes fails the job.

The [README transaction](../README.md#first-transaction-from-the-public-registry) runs unchanged in a fresh project for each manager. No workspace links, overrides or prior lockfiles are used. The legacy check pins the registry cutoff and verifies the resolved 1.x siblings and EthereumJS engine. The latest check floats both npm tags. The Voltaire check independently bundles the published root entry with esbuild's browser platform, without builtin shims.

## Testing packed 2.0 candidates

After [workspace setup](../CONTRIBUTING.md#quick-start), run `pnpm exec bash scripts/publish-changesets.sh --verify-only` with Corepack available. This rehearses the coordinated release even during a publication hold. It builds the public packages, checks ZEVM, packs once and checks the README transaction with npm, pnpm and Yarn before recording the manifest digest. It restores the package manifests and removes the temporary archives without launching a publisher. The real release repeats these checks on the exact archives it uploads. A rehearsal cannot clear the fuzz and conformance hold or promote a dist-tag.

For a narrower experiment with only the runtime dependency closure, use

```sh
archives=$(mktemp -d)
pnpm -r --filter 'tevm...' --workspace-concurrency=4 --if-present run build:dist
pnpm -r --filter 'tevm...' --workspace-concurrency=4 exec pnpm pack --pack-destination "$archives"
node scripts/factory/registry-consumers.mjs candidate "$archives"
```

The root package comes from its tarball. A temporary loopback registry serves only the packed `@tevm` scope so each package manager resolves the declared dependency ranges itself. In this disposable project Yarn preapproves the local scope for its package age check. The remaining dependencies, including viem 2.58.15 and ZEVM 0.2.0 with its platform binary, must resolve from npm. These are in-memory checks. Passing them does not qualify full-client storage, clear a publication hold or move any dist-tags.
