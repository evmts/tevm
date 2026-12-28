// Copied into a clean consumer so all imports resolve through the installed archives.
import { tevmSimulate } from 'tevm/actions'
import { createZevmEngine } from 'tevm/node'

const target = '0x00000000000000000000000000000000000a11ce'
const slot = '0x' + '00'.repeat(32)
const word = (n) => '0x' + BigInt(n).toString(16).padStart(64, '0')
const context = '0x436000524260205248604052600143034060605260005460805260a06000f3'

function check(condition, message) {
	if (!condition) throw new Error(message)
}

export async function simulate(wasm = false) {
	const engine = createZevmEngine({ wasm, hardfork: 'osaka' })
	const rpc = (method, params = []) => engine.request({ method, params })
	try {
		const [from] = await rpc('eth_accounts')
		const call = { from, to: target, gas: 500000n }
		await rpc('evm_mine')
		await rpc('anvil_setStorageAt', [target, slot, word(11)])
		const head = await rpc('eth_getBlockByNumber', ['latest', false])
		// Inspect the actual response, including its header. A second simulation can have a different timestamp.
		let header
		const client = {
			async request(request) {
				check(request.method === 'eth_simulateV1', 'unexpected replay or fallback')
				const blocks = await engine.request(request)
				header = blocks[0]
				return blocks
			},
		}
		const run = (code) =>
			tevmSimulate(client, {
				calls: [call],
				stateOverride: { [target]: { code, stateDiff: { [slot]: word(99) } } },
			})
		const {
			calls: [first],
			executionId,
		} = await run(context)
		const expected = [BigInt(head.number) + 1n, header.timestamp, header.baseFeePerGas, head.hash, 99]
		check(BigInt(header.timestamp) > BigInt(head.timestamp), 'unexpected child timestamp')
		check(
			first.success && first.returnData === '0x' + expected.map((n) => word(n).slice(2)).join(''),
			'wrong block context or override',
		)
		check(executionId && (!first.inspection || first.inspection.executionId === executionId), 'unlinked inspection')
		if (first.callTrace) check(first.callTrace.output === first.returnData, 'trace observed different context')
		const {
			calls: [write],
			executionId: second,
		} = await run('0x4360005500')
		check(write.success && write.returnData === '0x' && executionId !== second, 'empty-return storage write')
		if (write.stateDiff) {
			check(write.inspection?.executionId === second, 'unlinked storage diff')
			check(write.stateDiff.post[target].storage[slot] === word(header.number), 'wrong slot value')
		} else {
			check(write.callTrace === null && write.inspection === null, 'incomplete inspection')
		}
		// Observe the empty-return write even on an older engine without an inline tracer.
		const bundle = await tevmSimulate(client, {
			calls: [call, { ...call, data: '0x01' }],
			stateOverride: { [target]: { code: '0x3660095743600055005b60005460005260206000f3' } },
		})
		check(
			bundle.success && bundle.calls[0].returnData === '0x' && bundle.calls[1].returnData === word(header.number),
			'wrong bundle write',
		)
		check(BigInt(await rpc('eth_getStorageAt', [target, slot, 'latest'])) === 11n, 'storage leaked')
		check((await rpc('eth_getCode', [target, 'latest'])) === '0x', 'code leaked')
		check((await rpc('eth_blockNumber')) === head.number, 'simulation advanced head')
		return { child: header.number, slot: bundle.calls[1].returnData, inline: Boolean(write.stateDiff) }
	} finally {
		await engine.close()
	}
}
