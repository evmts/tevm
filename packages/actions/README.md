# @tevm/actions

Browser-safe helpers over native ZEVM JSON-RPC. These functions encode calls and decode results; all EVM execution and state remain in the native server.

```js
import { tevmCall } from '@tevm/actions'
import { createPublicClient, http } from 'viem'

const client = createPublicClient({ transport: http('http://127.0.0.1:8545') })
console.log(await tevmCall(client, { to: '0x0000000000000000000000000000000000000123' }))
```

For an embedded Node.js engine use `createMemoryClient` from `@tevm/memory-client`. It binds these helpers to its native transport.

`tevmContract` uses the supplied arguments to select the overload for both calldata and return decoding. `tevmSetAccount` accepts storage slots and values as hex quantities or hex data up to 32 bytes and sends each as a left-padded 32-byte word.

Simulated calls accept runtime bytecode in `code`, including actions built with `withCode`. The call applies the code to the destination and preserves other account overrides. An addressless simulation uses the zero address. Submitting a transaction requires a sender or an account supplied by the node. With `addToBlockchain`, a pending transaction after mining or a reverted receipt throws an error carrying `txHash`.

Use [`tevmDeal`](docs/functions/tevmDeal.md) to set a native or ERC-20 balance. For ordered call bundles, `tevmSimulate` returns each call's result or revert, gas used, and asset movements.

```js
import { tevmSimulate } from '@tevm/actions'
import { createZevmEngine } from '@tevm/node'

const client = createZevmEngine()
try {
	const result = await tevmSimulate(client, {
		calls: [{ to: '0x0000000000000000000000000000000000000123', value: 1n }],
	})
	if (!result.success) throw new Error('Simulation failed')
} finally {
	await client.close()
}
```

With `eth_simulateV1`, bundles run without persisting writes. V1 returns `null` for traces and state diffs because `debug_traceCall` at the selected parent cannot reproduce the simulated child block. A backend without `eth_simulateV1` uses the latest block and temporarily mines transactions inside a snapshot, so the caller needs exclusive use of the node until cleanup finishes. Full storage replacement with `state` requires `eth_simulateV1`; both paths support storage patches with `stateDiff`.

The snapshot fallback marks calls that reverted before submission with `preflight: true` and zero gas used. For mined transactions, it reads the output by transaction hash before restoring the snapshot. With `trace: false`, it requests only the top call frame and omits traces from the result. If output is unavailable, `returnData` is `null` and the decoded result is omitted. A mined revert includes the receipt's gas use and allows later calls to run.
