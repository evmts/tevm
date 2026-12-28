import { encodeFunctionData, parseAbi } from 'viem'
import { expect, it, vi } from 'vitest'
import type { ConsoleLogEvent } from './ConsoleLogEvent.js'
import { createBlockPoller } from './createBlockPoller.js'
import { createLightClientBackend } from './createLightClientBackend.js'
import { createNativeBackend } from './createNativeBackend.js'
import { createZevmEngine } from './createZevmEngine.js'
import { importNativeNode, loadNativeNode, NATIVE_UNAVAILABLE } from './loadNativeNode.js'

const lightClient = vi.hoisted(() => ({ closed: false }))

vi.mock('@evmts/zevm/browser', () => ({
	createWasmLightClient: async () => ({
		sync: async () => {
			throw new Error('consensus upstream unreachable')
		},
		close: async () => {
			await new Promise((resolve) => setTimeout(resolve, 5))
			lightClient.closed = true
			throw new Error('close failed')
		},
	}),
}))

it('gives the consoleLog handler its own copy of the arguments', async () => {
	const calldata = encodeFunctionData({ abi: parseAbi(['function log(string,uint256)']), args: ['hello %d', 42n] })
	const engine = createZevmEngine({
		consoleLog: (_message, { args }) => {
			;(args as unknown[]).length = 0
		},
		backend: {
			rpc: (json) => {
				const { id, method } = JSON.parse(json)
				return JSON.stringify({ jsonrpc: '2.0', id, result: method === 'tevm_drainConsoleLogs' ? [calldata] : '0x' })
			},
			close() {},
		},
	})
	const events: ConsoleLogEvent[] = []
	engine.events.on('consoleLog', (event) => events.push(event))
	try {
		await engine.request({ method: 'eth_call', params: [] })
		expect(events.map(({ args }) => args)).toEqual([['hello %d', 42n]])
	} finally {
		await engine.close()
	}
})

it('rejects an array of light client options', async () => {
	await expect(createLightClientBackend([] as never)).rejects.toThrow('requires an options object')
})

it.each(["'", '"'])('explains a missing native addon when the loader quotes its name with %s', (quote) => {
	const cause = Object.assign(new Error(`Cannot find module ${quote}@evmts/zevm${quote}`), { code: 'MODULE_NOT_FOUND' })
	const load = vi.fn(() => {
		throw cause
	})
	expect(() => loadNativeNode({ createRequire: () => load } as never)).toThrow(
		expect.objectContaining({ message: expect.stringContaining('Install `@evmts/zevm`'), cause }),
	)
	expect(load).toHaveBeenCalledWith('@evmts/zevm')
})

it('reports an addon that does not export NativeNode as unavailable', async () => {
	expect(() => loadNativeNode({ createRequire: () => () => ({}) } as never)).toThrow(NATIVE_UNAVAILABLE)
	vi.doMock('@evmts/zevm', () => ({ NativeNode: undefined }))
	try {
		await expect(importNativeNode()).rejects.toThrow(NATIVE_UNAVAILABLE)
	} finally {
		vi.doUnmock('@evmts/zevm')
	}
})

it('waits for the light client to close, then rejects with the first sync error', async () => {
	const options = { network: 'sepolia', executionRpcs: [], consensusRpcs: [] }
	await expect(createLightClientBackend(options as never)).rejects.toThrow('consensus upstream unreachable')
	expect(lightClient.closed).toBe(true)
})

it.each(['muirglacier', 'arrowglacier', 'grayglacier', 'merge'])(
	'asks for a newer addon when an old one rejects the hardfork %s',
	(hardfork) => {
		class OldAddon {
			constructor(config: object) {
				if ('hardfork' in config) throw new Error('invalid node configuration')
			}
			rpc() {
				return null
			}
			close() {}
		}
		expect(() => createNativeBackend(OldAddon as never, { hardfork } as never)).toThrow(/upgrade `@evmts\/zevm`/)
	},
)

it('answers an invalid request without an id on every dispatch path', async () => {
	const unsupported = new Error('this binary does not support rpcAsync')
	const paths: Record<string, () => Promise<null>> = {
		resolves: async () => null,
		rejects: () => Promise.reject(unsupported),
		throws: () => {
			throw unsupported
		},
	}
	for (const [name, rpcAsync] of Object.entries(paths)) {
		class Addon {
			rpcAsync = rpcAsync
			rpc() {
				return null
			}
			close() {}
		}
		const backend = createNativeBackend(Addon as never, {} as never)
		expect(JSON.parse(String(await backend.rpc('{"jsonrpc":"2.0"}'))), name).toMatchObject({
			id: null,
			error: { code: -32600 },
		})
		expect(await backend.rpc('{"jsonrpc":"2.0","method":"eth_chainId"}'), name).toBeNull()
	}
})

it('emits no block after the poller stops while a poll is in flight', async () => {
	vi.useFakeTimers()
	try {
		const answers: Record<string, unknown> = { eth_blockNumber: '0x1' }
		const block = Promise.withResolvers<unknown>()
		const emit = vi.fn()
		const execute = vi.fn(async ({ method }: { method: string }) =>
			method in answers ? answers[method] : block.promise,
		)
		const poller = createBlockPoller({
			enqueue: (task: () => Promise<void>) => task(),
			execute,
			events: { listenerCount: () => 1, emit },
			isClosed: () => false,
			observe: (task: () => Promise<void>) => task(),
		} as never)
		poller.onChange('block')
		await vi.waitFor(() => expect(poller.needsBaseline()).toBe(false))
		answers['eth_blockNumber'] = '0x2'
		const polled = poller.poll()
		await vi.waitFor(() =>
			expect(execute).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'eth_getBlockByNumber' })),
		)
		poller.stop()
		block.resolve({ number: '0x2' })
		await polled
		expect(emit).not.toHaveBeenCalled()
	} finally {
		vi.useRealTimers()
	}
})
