**@tevm/viem**

***

# @tevm/viem

TEVM actions over native ZEVM JSON-RPC. `createMemoryClient` already includes these actions. Use `tevmViemExtension` to attach them to another viem client.

## Mine a block over HTTP

From a consuming package in the [TEVM workspace](https://github.com/evmts/tevm/blob/main/CONTRIBUTING.md#quick-start),
install the local extension and its viem peer, then build the JavaScript entry points.

For a disposable example, use a fresh directory under `packages/` in a
scratch checkout. Run `pnpm init` there first so the workspace recognizes
it as a package. The following commands update its manifest and the
workspace lockfile.

```sh
pnpm add '@tevm/viem@workspace:^' 'viem@^2.58.10'
pnpm --filter '@tevm/viem...' build:dist
```

The example needs a TEVM server listening on `http://127.0.0.1:8545`.
To run one locally, install the server packages in a separate workspace
package and start the [server example](https://github.com/evmts/tevm/blob/main/packages/server/README.md)
with Node.js. For a disposable server, initialize a second directory
under `packages/` with `pnpm init` as above.

```sh
pnpm add '@tevm/server@workspace:^' '@tevm/memory-client@workspace:^' 'viem@^2.58.10'
pnpm --filter '@tevm/server...' build:dist
```

Keep the server running. In the package where you installed the extension,
run this ES module. It calls `anvil_mine` to advance the chain by one block.
On a fresh server the example prints `1n`.

```js
import { tevmViemExtension } from '@tevm/viem'
import { createPublicClient, http } from 'viem'

const client = createPublicClient({
	transport: http('http://127.0.0.1:8545'),
}).extend(tevmViemExtension())
await client.tevmMine({ blocks: 1 })
console.log(await client.getBlockNumber())
```

`createTevmTransport` from `@tevm/memory-client` creates an embedded native transport in Node.js. Browser applications should connect to a running native server with viem's HTTP transport.
