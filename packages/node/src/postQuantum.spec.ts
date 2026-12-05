import { describe, expect, it } from 'vitest'
import { createZevmEngine } from './createZevmEngine.js'

describe('createZevmEngine post-quantum options', () => {
	const mockBackend = {
		rpc: (json: string) => {
			const req = JSON.parse(json)
			if (req.method === 'eth_chainId') {
				return JSON.stringify({ jsonrpc: '2.0', id: req.id, result: '0x7a69' })
			}
			return JSON.stringify({ jsonrpc: '2.0', id: req.id, result: '0x0' })
		},
		close: () => {},
	}

	it('accepts bogota hardfork and postQuantum configuration', async () => {
		const engine = createZevmEngine({
			chainId: 31337,
			hardfork: 'bogota',
			postQuantum: {
				enableEip8141: true,
				enablePqPrecompiles: true,
			},
			backend: mockBackend,
		})
		await engine.ready()
		expect(engine.postQuantum).toEqual({
			hardfork: 'bogota',
			enableEip8141: true,
			enablePqPrecompiles: true,
		})
		expect(await engine.request({ method: 'eth_chainId' })).toBe('0x7a69')
		await engine.close()
	})

	it('rejects invalid hardfork or postQuantum option shapes', () => {
		expect(() =>
			createZevmEngine({
				hardfork: '',
				backend: mockBackend,
			}),
		).toThrow(TypeError)

		expect(() =>
			createZevmEngine({
				postQuantum: { enableEip8141: 'yes' as unknown as boolean },
				backend: mockBackend,
			}),
		).toThrow(TypeError)
	})
})
