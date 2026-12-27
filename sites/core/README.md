# Core documentation samples

Run these checks from `sites/core` with the Node version in [`.nvmrc`](../../.nvmrc).
The runner expects `node_modules/tevm` to resolve to the [workspace package](../../tevm/package.json).
If a same-version registry copy is installed, restore the workspace link
through the [repository setup](../../CONTRIBUTING.md#quick-start).

The theme and runner tests run offline without installed dependencies.
The runner tests use synthetic pages and check the fork guide with the endpoint unset or blank.

```sh
node --test scripts/styles.test.mjs scripts/verify-samples.test.mjs
```

To run the examples in the actual pages, first build the workspace packages
and native ZEVM addon. For an offline check, run the local subset.

```sh
pnpm verify:samples:local
```

The local check omits [the fork guide](pages/guides/forking.mdx). Add any new
guides that depend on upstream RPC to `networkPages` in the runner.

The full check requires network access. Set `MAINNET_RPC_URL` in the environment
to an Ethereum mainnet archive endpoint that supports `eth_getBalance` at block
20,000,000. With the variable unset or blank, the fork example stops before
creating a client. Use `pnpm verify:samples:local` to check the other guides offline.

```sh
pnpm verify:samples
```

The corresponding Smithers targets are `//sites/core:test` for the theme
and runner tests, `//sites/core:verifySamplesLocal` for the local subset, and
`//sites/core:verifySamples` for the full check. Use an environment with
upstream RPC access for the full target. Both `pnpm verify` and the deployment
gate still require the full check.

Node runs each TypeScript fence in a separate process and strips erasable
types without type-checking. Shell commands are illustrative. The runner
reports each failing sample with its original number, page and reason,
continues checking the other samples and retains the first failure's exit
status. The default timeout is 90 seconds per sample. Pass
`--timeout=30000` to the runner for a 30-second limit per sample.
