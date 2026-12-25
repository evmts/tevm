# @tevm/http-client

Connect to a TEVM JSON-RPC server backed by native ZEVM. The server owns execution and state; the client sends standard Ethereum and Anvil RPC requests.

```js
import { createHttpClient } from '@tevm/http-client'

const client = createHttpClient({ url: 'http://127.0.0.1:8545' })
console.log(await client.getBlockNumber())
console.log(
	await client.tevmGetAccount({
		address: '0x0000000000000000000000000000000000000123',
	}),
)
```

Run `pnpm native:server` in the repository to start the native server. Browser applications can use `createPublicClient` and `http` from `viem` directly.

`createHttpClient` sets viem's `cacheTime` to `0`, so `getBlockNumber()` always reads the server.

## Interoperability with the standalone 1.x CLI

`src/tevmCliInterop.spec.ts` runs the `tevm` binary from [evmts/tevm-cli](https://github.com/evmts/tevm-cli) against the native server, and this client against `tevm serve`. That repository still depends on the 1.x packages, so JSON-RPC is the only interface the two share. The suite uses loopback only and skips unless `TEVM_CLI_BIN` points at a built CLI. It was written against CLI commit `fa12fb25f6a25bf7e63bfbf269156fcfd84c3a32`.

Build the CLI in its own checkout with the Node and pnpm versions it pins:

```sh
pnpm install --frozen-lockfile
pnpm --filter @tevm/cli build
```

Then build this workspace and run the suite:

```sh
export TEVM_CLI_BIN=/path/to/tevm-cli/packages/tevm-cli/dist/cli.js
export TEVM_CLI_NODE=/path/to/node-26/bin/node
pnpm --dir packages/http-client exec vitest run src/tevmCliInterop.spec.ts
```

`TEVM_CLI_NODE` selects the Node binary for the CLI, because its `engines` range excludes the version in this repository's `.nvmrc`. Set `TEVM_CLI_INTEROP_REPORT` to a file path to save the reproducibility transcript and its SHA-256 digest.

| Data                              | 1.x CLI                 | Native 2.x packages |
| --------------------------------- | ----------------------- | ------------------- |
| State dump                        | account map             | hex blob            |
| Session file                      | version 1               | version 2           |
| `eth_getStorageAt` result         | compact, such as `0x2a` | 32-byte word        |
| `zevm_getAccount`, `eth_accounts` | method not found        | supported           |

State dumps and session files do not transfer between the two; both sides reject the other's format.
