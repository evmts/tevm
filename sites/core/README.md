# Core documentation samples

Run these checks from `sites/core` with the Node version in [`.nvmrc`](../../.nvmrc).
The runner expects `node_modules/tevm` to resolve to the [workspace package](../../tevm/package.json).
If a same-version registry copy is installed, restore the workspace link
through the [repository setup](../../CONTRIBUTING.md#quick-start).

The package resolution test runs offline without installed dependencies.

```sh
node --test scripts/verify-samples.test.mjs
```

To run the actual pages, first build the workspace packages and native ZEVM
addon. Set `MAINNET_RPC_URL` to an endpoint that can serve state at block
20,000,000. The [fork example](pages/guides/forking.mdx) otherwise contacts
a public endpoint.

```sh
pnpm verify:samples
```

Each TypeScript fence runs in a separate Node process. The runner reports
the first failing sample and page, or the number of executed samples and
the resolved `tevm` version and path. Shell commands are illustrative.
