# PORT-4177: flights for `@tevm/http-client`

A flight is a program of dependent RPC steps that runs on a remote TEVM server in one HTTP request. Later steps can use
results that exist only on the server. A flight commits completely or not at all, and a lost response is retried without
running it twice.

```js
import { createHttpClient } from '@tevm/http-client'
import { createFlightClient } from './src/index.js'

const { flight } = createFlightClient(createHttpClient({ url: 'http://127.0.0.1:8545' }))
const supply = await flight((f) => {
	const coin = f.deploy({ abi, bytecode })
	const vault = f.deploy({ abi: vaultAbi, bytecode: vaultBytecode, args: [coin] })
	f.write({ address: coin, abi, functionName: 'mint', args: [vault, 9n] })
	return f.read({ address: coin, abi, functionName: 'totalSupply' })
})
```

`createFlightEngine` wraps the engine given to the existing `createServer`. It needs no change to a published package.

## Run

Build the workspace packages and install `solc@0.8.30` where this directory can resolve them, then run:

```sh
node --test flight.test.mjs
node bench/bench.mjs
node demo.mjs
```

All servers and the latency and fault proxy listen on loopback only.

## Limits

- The first flight of each client needs one extra request, which reads the server's epoch.
- After a server restart, or when the server has evicted outcomes that might matter, a retried flight is refused. Its
  outcome is then unknown and `rolledBack` is `undefined`.
- Isolation covers requests sent through the wrapper. Code that uses the original engine directly can still interleave.
- Rollback covers what `evm_snapshot` covers.
- Refs can fill ABI `address`, `uint256` and `bytes32` arguments. Flights have no branches or loops.
- The server's `maxBodySize` applies to the whole flight (1 MiB by default).
- Independent reads gain nothing. Use viem's `batch` option for those.
