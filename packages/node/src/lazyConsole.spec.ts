import { encodeFunctionData, parseAbi } from 'viem'
import { expect, it, vi } from 'vitest'
import { createZevmEngine } from './createZevmEngine.js'

const loads = vi.hoisted(() => vi.fn())
vi.mock('@tevm/utils', async (original) => {
	loads()
	return original()
})

it('loads the console decoder only once, on the first nonempty drain', async () => {
	const calldata = encodeFunctionData({ abi: parseAbi(['function log(bool)']), args: [true] })
	const log = vi.fn()
	let entries: string[] = []
	const engine = createZevmEngine({
		consoleLog: log,
		backend: {
			rpc(json) {
				const { id, method } = JSON.parse(json)
				const result = method === 'tevm_drainConsoleLogs' ? entries : '0x'
				return JSON.stringify({ jsonrpc: '2.0', id, result })
			},
			close() {},
		},
	})
	try {
		const call = () => engine.request({ method: 'eth_call', params: [{ data: '0x' }, 'latest'] })
		await call()
		expect(loads).not.toHaveBeenCalled()
		entries = [calldata]
		await call()
		await call()
		expect(loads).toHaveBeenCalledOnce()
		expect(log).toHaveBeenCalledTimes(2)
	} finally {
		await engine.close()
	}
})
