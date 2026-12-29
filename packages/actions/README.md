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

`tevmGetAccount` verifies that deployed code contains whole hex bytes (`0x` for empty code) and that each storage slot and value has 1–64 hex digits after `0x`. It preserves short and padded forms and returns an empty map when storage is omitted or null.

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

A successful `eth_simulateV1` call may omit `returnData` or return `0x` for an empty result. If present, the field must be a `0x`-prefixed string of whole hex bytes. Malformed fields reject the simulation.

If a successful call returns bytes that do not match the ABI, `returnData` preserves the raw bytes and `result` is absent. The remaining calls are still reported. V1 encodes native transfers as three-topic Transfer events with a 32-byte value at `0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee`. These markers appear in `assetChanges` and are filtered from `logs`. A real event with the same address and shape is indistinguishable. Use `call.rawLogs ?? call.logs` to read all events in backend order.

With `eth_simulateV1`, bundles run without persisting writes. Single calls can also include `debug_traceCall` output. A backend without `eth_simulateV1` uses the latest block and temporarily mines transactions inside a snapshot, so the caller needs exclusive use of the node until cleanup finishes. Full storage replacement with `state` requires `eth_simulateV1`; both paths support storage patches with `stateDiff`.
