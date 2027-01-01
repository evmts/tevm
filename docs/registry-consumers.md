# Testing the registry examples

Use Node.js 24.22.3, npm 11, pnpm 10.33.4 and Yarn 4.19.0 on Linux. Run these commands from the repository root.

```sh
node --test scripts/factory/registry-consumers.test.mjs
node scripts/factory/registry-consumers.mjs quickstart
node scripts/factory/registry-consumers.mjs legacy
node scripts/factory/registry-consumers.mjs latest
node scripts/factory/registry-consumers.mjs voltaire
node scripts/factory/registry-consumers.mjs deployoor
```

The first command runs the [offline tests](../scripts/factory/registry-consumers.test.mjs) of the version, install and Deployoor checks described below. The others install published packages.

Each registry command replaces `registry-consumers.json` with the stage, resolved dependency versions and first failure for each clean install. Running without an argument checks all five modes. Any failure exits nonzero. The daily [registry workflow](../.github/workflows/registry-consumers.yml) uses `monitor` mode and uploads the combined report whenever one is available, including after a failed check. If setup or tests fail before a report is created, the upload step only warns. It warns on the known missing `ekta` and `EOFContainer` exports for the current 1.x tag and unresolved Node builtins in the Voltaire 0.7.0 browser bundle. A failure in the quickstart, legacy example or pinned Deployoor fixture, or a new failure in the other probes fails the job.

The npm-only `quickstart` check installs the five exact versions in the [standalone example](node/src/content/docs/start/quickstart.mdx#standalone-npm-example). It copies only `package.json` and `package-lock.json` to another empty project and runs `npm ci --ignore-scripts`. Both installs must resolve the five pins and transfer 1 ETH in block 1. The report records both outputs and the SHA-256 digest of the lockfile, which must remain unchanged during replay.

Run `node --test scripts/factory/registry-consumers.test.mjs` to check the [CLI reference and session example](node/src/content/docs/reference/cli.mdx) for `--block-count`, the flag for the [mine command’s `blockCount` option](../cli/src/commands/mine.tsx).

The offline tests also check that the [MCP setup examples](../packages/mcp/README.md#install-and-run) point to the local CLI declared in the package manifest. They verify that the Claude Code and Codex commands quote the CLI path so a checkout can contain spaces. They do not start a native EVM session.

The [README transaction](../README.md#first-transaction-from-the-public-registry) runs unchanged in a fresh project for each manager. The README runs use no workspace links, overrides or prior lockfiles. The legacy check pins the registry cutoff and verifies the resolved 1.x siblings and EthereumJS engine. The latest check floats both npm tags. For npm it runs `npm install tevm viem` in an empty project with lifecycle scripts disabled in the monitor environment. The Voltaire check independently bundles the published root entry with esbuild's browser platform, without builtin shims.

## Testing the 1.x npm fix

The public `tevm@1.0.0-next.149` accepts incompatible release candidates through its dependency ranges. EthereumJS 10.2 no longer exports `EOFContainer`, and newer viem releases omit chain exports such as `ekta` used by the generated presets. The 1.x candidate selects matching Tevm packages and EthereumJS 10.1.3. npm automatically installs the EVM peer alongside Tevm so an upgrade does not leave hoisted packages using the incompatible engine. The ESM and CommonJS entry points of `@tevm/common` load those presets through a private npm alias for the older chain catalog. Public types and other viem helpers still resolve the application’s viem peer.

Run in a clean, disposable Linux container with TypeScript 6.0.3 (`tsc`) on PATH, npm registry access and no credentials. The output directory must not exist. This check runs install scripts as an npm user would.

```sh
node scripts/factory/verify-npm-1x.mjs /tmp/tevm-1x
```

The verifier checks both original tarballs against their SHA-512 digests before extraction. It updates both manifests, redirects the two chain imports and repairs the facade declarations. JSON-RPC types come from actions. The declarations omit five names that the selected packages never exported. The verifier compares every repacked file with the expected tree. A loopback registry adds the candidates to the public version history and changes only the simulated `tevm` latest tag. The verifier runs `npm install tevm viem` from scratch and over the previous release, then replays each lockfile with `npm ci`. It checks package versions and archive integrity, checks a strict TypeScript consumer and its library declarations with both Tevm and viem chains, loads CommonJS and runs the README transaction, contract call and revert in ESM.

Passing writes two candidate archives and prints their integrity hashes. It does not publish, change any public tags or lift the [workspace release hold](../.changeset/.publish-hold).

### Repairing a 1.x server upgrade

An existing npm lockfile from `tevm@1.0.0-next.149` can leave `@tevm/server` using hoisted release candidates of `@tevm/decorators` and `@tevm/actions`. The root import can work while `import 'tevm/server'` fails on the missing `NoSignerAvailableError` export. Replaying that lockfile with `npm ci` preserves the mismatch.

Use these steps only once `tevm@1.0.0-next.150` is available in your registry. For an app that lists `tevm` as a regular dependency and has no other direct Tevm packages, keep `package-lock.json` and reinstall just `tevm`. This lets npm prune its old dependencies while keeping the app’s viem version.

```sh
npm uninstall tevm
npm install --save-exact tevm@1.0.0-next.150
npm ci
node --input-type=module -e "import { createServer } from 'tevm/server'; console.log(typeof createServer)"
node -e "console.log(typeof require('tevm/server').createServer)"
```

Both commands should print `function`. Review the manifest and lockfile changes together. If another package still needs an incompatible release candidate, use `npm explain @tevm/decorators` to find its importer. The verifier above checks both server imports on fresh installs and after this repair, then repeats them after `npm ci`.

### Releasing the 1.x npm fix

The reviewed exception covers only the two SHA-512 digests in [the maintenance publisher](../scripts/factory/publish-npm-1x.mjs). The workspace publisher still refuses every release while the hold file exists. The 1.x fix targets standard npm peer resolution. A project that explicitly requires a different EthereumJS EVM may see a peer conflict. The removed declaration names are `ScriptParams`, `ScriptResult`, `TevmScriptError`, `CreateScript` and `DeployArgs`. Strict Yarn Plug'n'Play still encounters missing viem peers in older transitive packages. Optional server and bundler integrations need their host frameworks.

1. Verify the fuzz and conformance results and rerun the command above without credentials. Compare both hashes. Attach the exact files to the **draft** GitHub release `npm-compat-1.0.0-next.150`. Never repack or publish the GitHub draft. The npm provenance identifies the publishing commit. Use the archive hashes and Cloudflare test logs to verify the separate build.
2. In [release.yml](../.github/workflows/release.yml), manually select `main` and enable `npm_1x`. Review the dispatch commit, gate results, archive hashes and draft before approving its `npm-release` deployment. Ordinary pushes and dispatches with the box unchecked still use Changesets.
3. The protected job uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). It needs direct publish permission on both packages and dist-tag permission on `tevm`. It stages common first, then the facade under `compat-1x`, confirms both registry integrity hashes, then promotes only `tevm` to `latest`. A partial release can resume from matching staged versions. A changed hash, hold, main commit, viem version or existing latest tag requires investigation.
4. Repeat the clean install and upgrade against public npm before replacing the onboarding pins. Remove the one-time dispatch path and return the hold to workspace-only text after publication.

## Replaying Deployoor's install

[Deployoor #47](https://github.com/raycashxyz/deployoor/pull/47) replaced the TEVM-backed `@deployoor/testing@0.3.1` with EDR in [0.4.0](https://github.com/raycashxyz/deployoor/blob/46486ae8fda863f97321063a6e72fd1c77f209ab/packages/deployoor-testing/CHANGELOG.md#L43). The subsequent [compiler removal](https://github.com/raycashxyz/deployoor/pull/62) is a separate change. These checks exercise the published testing client. They cover neither the full Deployoor suite nor the compiler.

Run each command separately in a disposable Linux environment with registry access and no credentials. Select `npm`, `pnpm` or `yarn` on PATH. The runner disables install scripts and uses a clean home directory. No RPC service or external wallet is needed.

```sh
node scripts/factory/deployoor-consumer.mjs --manager npm --profile incident
node scripts/factory/deployoor-consumer.mjs --manager npm --profile floating
node scripts/factory/deployoor-consumer.mjs --manager npm --profile pinned
node scripts/factory/deployoor-consumer.mjs --manager npm --profile regression
node scripts/factory/deployoor-consumer.mjs --manager npm --profile edr
```

Each run uses `deployoor@0.7.1`. The first four profiles use `@deployoor/testing@0.3.1`, which depends on `tevm@1.0.0-next.149`. The [manifest builder](../scripts/factory/deployoor-consumer.mjs) applies overrides only in the consuming project.

| Profile | What it checks |
| --- | --- |
| `incident` | Reconstruct the public install when #47 opened, with viem 2.55.18 and an August 18, 2026 cutoff. Under Node 24, npm installed and CommonJS loaded, then the ESM import failed on `NoSignerAvailableError`. Yarn's age filter rejected a ZEVM platform package. Current registries can report different errors. |
| `floating` | Keep the [workspace's viem 2.46.0](https://github.com/raycashxyz/deployoor/blob/db7617a5eedf1c8f10ce96da1cbfdd190c9be7e4/pnpm-workspace.yaml) and let transitive dependencies float. A fresh install can now fail on `EOFContainer`. |
| `pinned` | Constrain viem, EthereumJS EVM, actions, block, blockchain, receipt manager and VM in the root manifest. This 1.x workaround must pass on all three managers in the daily monitor. |
| `regression` | Change only the VM from `1.0.0-next.148` to `1.0.0-rc.151`. The imports can succeed and the transaction still fail with `invalid block stateRoot`. |
| `edr` | Run the same fixture on `@deployoor/testing@0.4.0` with `@nomicfoundation/edr@0.15.0` and viem 2.46.0, without overrides. |

Failures exit nonzero, including the diagnostic profiles. Check the first failing stage and message. A network timeout cannot demonstrate the import bug. The cutoff approximates historical resolution and excludes later updates. Use it only for investigation.

After both entry points load, the [fixture](../scripts/factory/deployoor-fixture.cjs) calls `createTestClients()`, sends 1 ETH and checks its mined receipt. It deploys a contract returning 42, sends it a reverting transaction with 1 wei, checks the failed receipt and verifies the contract kept zero and the recipient kept 1 ETH. Look for `"stage":"passed"` and a proof with the transaction hash, balances, answer and revert flag. JSON also records resolved versions, SHA-256 digests of the fixture and lockfile, and wall time in milliseconds for each stage. Timing includes process startup and varies with machine load.

By default the runner cleans up. To retain the manifest, lock and installed files for inspection or offline replay, pass an empty directory outside the checkout.

```sh
work=$(mktemp -d)
node scripts/factory/deployoor-consumer.mjs --profile pinned --work "$work" &&
  (cd "$work" && node fixture.cjs)
```

Delete that temporary directory after inspection. Existing 1.x users should preserve their known-good lockfile. A passing pinned fixture cannot repair a published manifest for libraries downstream.

## Testing packed 2.0 candidates

A caret range such as `^1.0.0-next.149` can resolve to `1.0.0-rc.153`. A registry with one staged version cannot expose that future drift. During ordered release preparation we pin prerelease runtime and optional dependencies between workspace packages to their tested versions. The packed-manifest check rejects a floating prerelease even when it accepts today's candidate. Stable dependencies retain their existing ranges, as do peers and development tools.

After [workspace setup](../CONTRIBUTING.md#quick-start), run `pnpm exec bash scripts/publish-changesets.sh --verify-only` with Corepack available. This rehearses the coordinated release even during a publication hold. It builds the public packages, checks ZEVM, packs once and checks the README transaction with npm, pnpm and Yarn before recording the manifest digest. It restores the package manifests and removes the temporary archives without launching a publisher. The real release repeats these checks on the exact archives it uploads. A rehearsal cannot clear the fuzz and conformance hold or promote a dist-tag.

For a narrower experiment with only the runtime dependency closure, use

```sh
archives=$(mktemp -d)
pnpm -r --filter 'tevm...' --workspace-concurrency=4 --if-present run build:dist
pnpm -r --filter 'tevm...' --workspace-concurrency=4 exec pnpm pack --pack-destination "$archives"
node scripts/factory/registry-consumers.mjs candidate "$archives"
```

The root package comes from its tarball. A temporary loopback registry serves only the packed `@tevm` scope so each package manager resolves the declared dependency ranges itself. In this disposable project Yarn preapproves the local scope for its package age check. The remaining dependencies, including viem 2.58.15 and the exact ZEVM version pinned by the packed `@tevm/node` with its platform binary, must resolve from npm. These are in-memory checks. They do not qualify full-client storage.

The candidate check is required before publishing the staged archives. It records each archive's SHA-512 integrity and the SHA-256 digests of the loaded native addon and WebAssembly reactor. Each manager runs the README transaction with the 2.x manual mining option, then checks block height, timestamp, base fee, parent hash, storage overrides, and an empty-return write followed by a read. The selected head, original slot and bytecode must survive the simulation unchanged. A backend without inline inspection still has to prove the write through the second call in the bundle.

To repeat the same simulation in a real browser worker and in Cloudflare's local Workers runtime on Linux x64, supply a separate tools directory. These tools stay outside the clean consumer, which imports only the staged SDK and its declared dependencies.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" --ignore-scripts --no-audit --no-fund esbuild@0.28.2 playwright@1.64.1 workerd@1.20261217.1
"$tools/node_modules/.bin/playwright" install chromium
node scripts/factory/registry-consumers.mjs candidate "$archives" "$tools"
```

The browser worker hashes the reactor bytes before instantiation. The Workers check binds those bytes as a compiled module. The host checks fail on a digest or result mismatch. They run once against npm's install. All three managers still exercise both engines in Node. The publication hold remains in effect. These checks do not move dist-tags or publish packages.
