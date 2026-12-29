## Contributing to Tevm

## Quick start

1. Install the Node and pnpm versions pinned by the repository

```bash
corepack enable
corepack prepare pnpm@10.33.4 --activate
pnpm --version
```

Use the Node version in `.nvmrc` (for example with `nvm use`).

2. Install mise, which installs the pinned Bun, Foundry, uv, and Zig releases from `mise.toml`

```bash
brew install mise   # or: curl https://mise.run | sh
mise install
```

3. Install Rust. The ZEVM addon build runs `cargo` for Voltaire's Rust crypto

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

4. Bootstrap the local coding-factory dependencies

The factory uses unpublished Flows source at the pinned `vendor/flows` gitlink. It must not resolve Smithers packages from npm. Native execution builds from sibling `../zevm`, `../voltaire`, `../guillotine-mini`, and `../guillotine` checkouts (pinned in `factory/native-dependencies.json`); keep these repositories beside TEVM.

```bash
node scripts/factory/checkout-native.mjs
node scripts/factory/bootstrap.mjs --install
node scripts/factory/preflight.mjs --mode core
```

Run the native checkout first. It creates missing siblings and stops if an existing sibling differs from its pin, preserving that checkout. Bootstrap runs pnpm, which needs ZEVM's workspace packages in place to link the correct platform addon. If you installed dependencies first, rerun `mise exec -- pnpm install --frozen-lockfile` after checkout.

Core preflight checks the local tools and dependencies. Maintainers with GitHub authentication and the integration secrets can run `pnpm factory:preflight` for the full checks.

The bootstrapper never rewrites an existing checkout. If a submodule worktree is at a different revision, reconcile it manually (`git submodule update -- vendor/flows`).

5. Update submodules

```bash
git submodule update --init
```

The factory initializes only the paths `//:vendor` declares. ZEVM is a sibling checkout rather than a TEVM submodule. After native edits, run `mise exec -- node scripts/factory/build-native.mjs` to rebuild the addon from current source.

6. Set environment variables

In your path must be the following environment variables for the tests

```bash
export TEVM_TEST_ALCHEMY_KEY=
export TEVM_RPC_URLS_MAINNET=
export TEVM_RPC_URLS_OPTIMISM=
```

The RPC values are comma-separated lists of at least one provider URL. Tests
rate-limit and load-balance across the list. Full factory preflight requires all
three variables but reports only whether each is set, never its value.

7. Run everything

`pnpm allz` will run everything

`pnpm all` will run a smaller subset of everything

```bash
pnpm allz
```

This includes

- linting package.json
- linting npm build
- linting unused deps
- linting source code
- generated docs
- building all .d.ts types for all packages
- building all cjs for all packages
- building Rust libraries
- running all tests
- running all dev fixtures

8. Read [AGENTS.md](./AGENTS.md), the [monorepo section](#monorepo), and the [packages section](#packages).

## Coding factory

The factory turns common repository work into typed, bounded targets. Start with read-only discovery and an inert plan:

```bash
pnpm factory:check
pnpm factory:query
pnpm exec smthrs target //packages/node:typecheck --plan
```

Issue intake is deterministic and copies no issue body into its result:

```bash
node scripts/factory/issue-intake.mjs --issue 123 --format markdown
```

Maintainers may use `factory:ready` to authorize a candidate after intake. That label does not authorize a commit, push, pull request, merge, release, deployment, fork, or use of secrets. Maintainers can authorize an agent to review, commit, push and merge once the required checks pass. Publication follows the release controls, including the reason recorded in `.changeset/.publish-hold`. The common npm entry point refuses publication while this file exists. Remove it in a reviewed change after the stated gates pass. See [factory/README.md](./factory/README.md) for the full lifecycle and operator setup.

The Smithers contributor portal links each supported issue form, the explicit
GitHub fork flow, bootstrap instructions, safe no-input desktop targets, and
copyable parameterized agent lanes:

```bash
pnpm factory:ui-check
pnpm factory:ui
```

Its checked-in facts are generated from policy, issue forms, and
`.smithers/UI.json`; run `pnpm factory:contributor-data-write` after changing
one of those sources.

Before pushing, run the two deterministic trust boundaries independently:

```bash
pnpm exec smthrs target //:mechanicalPrePush --no-cache
pnpm exec smthrs target //:externalIntegrationTests --no-cache
```

The first runs daemonless, cloud-disabled Nx checks with loopback-only network
access and no RPC secrets. The second is the explicit maintainer integration
lane for compiler downloads, live RPC tests and the published npm quickstart. `//:prePush` adds the
PR-history-derived agent lints to both.

## Secrets

Many tests use Alchemy or another configured RPC provider. Keep
`TEVM_TEST_ALCHEMY_KEY` and the RPC failover lists in your shell; Flows passes
them only to targets that declare them.

## Nx can get slow

Sometimes you may notice nx slowing down single tasks taking a very long time consistentally. When this happens try running `pnpm nx reset` and it should reset it to being fast again.

## Monorepo

Tevm is a monorepo using

- [nx](https://nx.dev/concepts/mental-model) for caching and task management
- [pnpm](https://pnpm.io/) (`pnpm@10.33.4`, pinned in `packageManager`) for workspace `node_modules` and script execution
- [changesets](./.changeset/) for package versioning
- the local [Flows coding factory](./factory/README.md) for governed target execution and issue processing

For a list of all workspace packages, see [pnpm-workspace.yaml](./pnpm-workspace.yaml).

## Packages

Tevm is heavily broken up into small packages. To see the entire package graph use nx

```bash
pnpm exec nx graph
```

For more information the [reference docs](https://tevm.sh) are a useful resource. They are generated from the source code and link back to it

#### Packages that live in other repositories

The Effect 4 DI node, bundler, language tooling, test, logger, ethers, and example code live in standalone repositories. Contribute there, not here. The [README](./README.md#repository-map) has the full map.

- `@tevm/effect` (Effect 4 DI node over ZEVM + Voltaire): [evmts/tevm-effect](https://github.com/evmts/tevm-effect)
- Bundler plugins, compiler, config, solc, resolutions, runtime, whatsabi, the Rust crates, `@tevm/lsp`, `@tevm/ts-plugin`, and the VS Code extension: [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler)
- `@tevm/test-utils`, `@tevm/test-matchers`, and `@tevm/test-node`: [evmts/tevm-test](https://github.com/evmts/tevm-test)
- `@tevm/logger`: [evmts/tevm-logger](https://github.com/evmts/tevm-logger)
- `@tevm/ethers`: [evmts/tevm-ethers](https://github.com/evmts/tevm-ethers)
- `tevm-run`: [evmts/tevm-cli](https://github.com/evmts/tevm-cli)
- Example apps: [evmts/tevm-examples](https://github.com/evmts/tevm-examples)

#### Runtime packages

- [packages/\*](./packages) holds the native client, full/light clients, JSON-RPC servers, MCP server, actions, and their supporting packages.
- [@tevm/contract](./packages/contract) is kept here until [evmts/tevm-contract](https://github.com/evmts/tevm-contract) publishes a release the native packages can depend on.
- [tevm](./tevm) is the `tevm@2.0.0` umbrella facade that re-exports the core runtime packages above (`tevm/bundler/*` was removed in 2.0).

#### Docs

- [@tevm/node-docs](./docs/node) is the Astro Starlight documentation site for [tevm.sh](https://tevm.sh). Build it with `pnpm --dir docs/node build` (which runs `astro build` and `scripts/factory/emit-docs-markdown.mjs`) and refresh `docs/node/public/llms.txt` with `node scripts/factory/generate-llms-txt.mjs --write`.

## Code best practices

#### JavaScript with jsdoc

`@tevm` is written in javascript with jsdoc so its `esm` build does not need to be built. This means any user using modern `esm` will be using the same src code in their node_modules as what is here.

This means all tevm packages run without being built by default and the same src code is shipped to most users

- [packages/node/src/index.js](./packages/node/src/index.js) - example entrypoint to a TEVM package

**Note** there is still 100% typesafety. TypeScript is able to typecheck via setting `checkJs: true` in the tsconfig and using jsdoc.

#### Types

The types are built to cache their result for end users.

```bash
pnpm build:types
```

- [tsconfig.factory.json](./tsconfig.factory.json) - repository factory tsconfig
- [@tevm/tsconfig](./configs/tsconfig/base.json) - base tsconfig inherited across packages

## Running tests

```bash
pnpm test
```

Note: `bun test` invokes Bun's test runner instead of [Vitest](https://vitest.dev) and will fail on Vitest suites; use `pnpm test` (`pnpm test:run`).

## Fixtures

**Note**: The bundler and `ts-plugin` fixtures moved to [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler) with their packages. Runtime packages keep their deterministic test fixtures under `fixtures/` (for example `packages/actions/fixtures/` and `packages/node/fixtures/`) and run them via `pnpm test`.

## Check the published npm quickstart

Run `node scripts/verify-npm-quickstart.mjs` from a trusted checkout in a disposable environment with public npm access and no credentials. It installs the [documented example](docs/node/src/content/docs/start/quickstart.mdx#standalone-npm-example) outside the workspace with install scripts disabled. It checks the exact installed versions, imports the facade, reads the initial block height, mines a transfer, verifies the receipt and recipient balance, and removes the temporary project. A nonzero exit means the install, version check or example failed. If an import fails, rerun the documented steps in an empty directory and inspect the dependency tree with `npm ls` before changing a pin.

The offline `//scripts:npmQuickstartTest` uses package fixtures and rejects bare installs and floating tags in the READMEs and onboarding pages. It checks the standalone program against the reviewed source in the verifier before running it. Update both copies together.

The external integration suite includes `//scripts:npmQuickstartLive` with network access and no declared secrets. The default Git hook can reuse a cached success. Before release and after changing pins, run `pnpm exec smthrs target //scripts:npmQuickstartLive --no-cache` or the direct Node command above for a fresh registry result. The separate archive checks in `scripts/factory/verify-publish-smoke.mjs` validate workspace candidates before publication.

## Running linter

By default `pnpm lint` runs Biome in `--write` mode; use `pnpm lint:check` and `pnpm format:check` for read-only verification:

```bash
pnpm lint
pnpm lint:check && pnpm format:check
```

The linter and formatter used is Biome (not Prettier or ESLint).

#### Generating docs

Docs are generated in the `docs` folder of every package as well as the [main docs site](./docs):

```bash
pnpm generate:docs
```

Docs are generated based on the jsdoc and type errors

#### Barrel files

Whenever a new API is added, you will need to update a lot of barrel files. Though tedious this helps keep the packages stable from accidental breaking changes or exporting something that should be private. You will need to update the following places:

- All the `index.js` in your package
- Possibly the top level `src/index.ts` to update the types too if
- Update the [tevm](./tevm) package (unless it's a build tool change)
- Update `@tevm/bundler` in [evmts/tevm-bundler](https://github.com/evmts/tevm-bundler) if it's a build tool api

If you add a lot of files, there is a tool to automatically generate a barrel file in your folder in [`scripts`](./scripts/createBarrelFiles.ts)

## Clean build

If you ever have a `wtf` moment, consider doing a clean build. It will remove node_modules and then rebuild repo from scratch

```
pnpm all:clean
```

## Claude Commands

This repository includes several helpful Claude commands in the `.claude/commands/` directory that can automate common tasks. Here's how to use them:

### Commit (`/commit`)

Creates well-formatted commits with conventional commit messages and emoji:

- Runs pre-commit checks (lint, build, generate docs)
- Helps analyze and format changes with appropriate commit types and emojis
- Suggests splitting large changes into atomic commits
- Options: `--no-verify` to skip pre-commit checks

### Add Gitmoji Hook (`/.claude/commands/add-gitmoji.md`)

Installs the gitmoji commit hook to select emoji for commits using an interactive prompt:

- Creates the hooks directory if needed
- Sets up the prepare-commit-msg hook
- Makes the hook executable

### Git Worktrees (`/.claude/commands/create-worktrees.md`)

Helps manage git worktrees for better workflow:

- Create worktrees for all open PRs
- Create a new branch and worktree
- Clean up stale worktrees

### Husky Pre-commit Checks (`/.claude/commands/husky.md`)

Verifies the repo is in a working state by running:

- Dependency installation (`pnpm i`)
- Linting (`pnpm lint`)
- Type checking and builds (`pnpm nx run-many --targets=build:types,build:dist...`)
- Tests (`pnpm nx run-many --target=test:coverage`)
- Package.json sorting
- Package linting

### Update Solidity Versions (`/.claude/commands/update-solidity.md`)

Helps update Solidity compiler version support in the @tevm/solc package:

- Checks for new Solidity releases
- Uses the version script to get version hashes
- Updates appropriate files with new versions
