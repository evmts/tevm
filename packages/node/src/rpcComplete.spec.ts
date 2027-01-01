import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createZevmEngine } from './createZevmEngine.js'
import type { ZevmBackend, ZevmEngine, ZevmEngineEvents } from './index.js'
import { NativeRpcError } from './NativeRpcError.js'

type Completion = ZevmEngineEvents['rpcComplete'][0]

const engines: ZevmEngine[] = []
function setup(rpc: ZevmBackend['rpc']) {
	const engine = createZevmEngine({ backend: { rpc, close() {} } })
	engines.push(engine)
	return engine
}

afterEach(async () => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	await Promise.all(engines.splice(0).map((engine) => engine.close()))
})

describe('rpcComplete', () => {
	it('times only backend work, omits private data and keeps typed results and errors intact', async () => {
		vi.useFakeTimers()
		const sensitive = 'https://private.invalid/a'
		const fault = new Error(sensitive)
		const error = { code: -32602, message: sensitive, data: { secret: sensitive } }
		const engine = setup(async (json) => {
			const { id } = JSON.parse(json)
			vi.advanceTimersByTime(7)
			if (id === 1) return JSON.stringify({ jsonrpc: '2.0', id, result: sensitive })
			if (id === 2) return JSON.stringify({ jsonrpc: '2.0', id, error })
			if (id === 3) return '{"jsonrpc":"2.0","id":12,"result":null}'
			throw fault
		})
		const seen: Completion[] = []
		engine.events.on('request', () => vi.advanceTimersByTime(10))
		engine.events.on('response', () => vi.advanceTimersByTime(15))
		engine.events.on('rpcComplete', (event) => {
			expectTypeOf<keyof typeof event>().toEqualTypeOf<'api' | 'outcome' | 'durationMs'>()
			expectTypeOf(event.api).toEqualTypeOf<'request' | 'rpc'>()
			expectTypeOf(event.durationMs).toEqualTypeOf<number>()
			seen.push(event)
		})
		const request = { method: sensitive, params: [sensitive] }
		const result = engine.request(request)
		const rejected = engine.request(request)
		await expect(result).resolves.toBe(sensitive)
		await expect(rejected).rejects.toBeInstanceOf(NativeRpcError)
		await expect(rejected).rejects.toMatchObject({ code: -32602, data: error.data })
		await expect(engine.request(request)).rejects.toThrow('id 12')
		await expect(engine.request(request)).rejects.toBe(fault)
		expect(seen).toStrictEqual([
			{ api: 'request', outcome: 'success', durationMs: 7 },
			{ api: 'request', outcome: 'rpc_error', durationMs: 7 },
			{ api: 'request', outcome: 'invalid_response', durationMs: 7 },
			{ api: 'request', outcome: 'backend_error', durationMs: 7 },
		])
	})

	it('classifies each raw dispatch once without rewriting replies or emitting typed payloads', async () => {
		const ok = '{"jsonrpc":"2.0","id":"private","result":"sensitive"}'
		const failure = '{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"private"}}'
		const raw = '{"jsonrpc":"2.0","method":"private","params":["private"],"id":"private"}'
		const cases = [
			[raw, ok, 'success'],
			['{}', failure, 'rpc_error'],
			[`[${raw},{}]`, `[\n ${ok},${failure} ]`, 'rpc_error'],
			['{"jsonrpc":"2.0","method":"private"}', null, 'no_response'],
			[raw, 'bad', 'invalid_response'],
			[raw, '[]', 'invalid_response'],
			[`[{},${raw}]`, `[${failure},{}]`, 'invalid_response'],
			[raw, '{"jsonrpc":"2.0","id":1,"error":null}', 'invalid_response'],
			[raw, '{"jsonrpc":"2.0","result":null}', 'invalid_response'],
		] as const
		const fault = new Error('sensitive')
		const inputs: string[] = []
		const engine = setup((json) => {
			const next = cases[inputs.length]
			inputs.push(json)
			if (!next) throw fault
			return next[1]
		})
		const seen: Completion[] = []
		const typed: unknown[] = []
		engine.events.on('request', (request) => typed.push(request))
		engine.events.on('response', (response) => typed.push(response))
		engine.events.on('rpcComplete', (event) => seen.push(event))
		for (const [input, reply] of cases) expect(await engine.rpc(input)).toBe(reply)
		await expect(engine.rpc(raw)).rejects.toBe(fault)
		expect(inputs).toEqual([...cases.map(([input]) => input), raw])
		expect(typed).toEqual([])
		const outcomes = [...cases.map(([, , outcome]) => outcome), 'backend_error']
		expect(seen).toStrictEqual(outcomes.map((outcome) => ({ api: 'rpc', outcome, durationMs: expect.any(Number) })))
		expect(seen.every(({ durationMs }) => Number.isFinite(durationMs) && durationMs >= 0)).toBe(true)
	})

	it('isolates throwing and rejecting listeners and excludes pre-dispatch failures', async () => {
		const engine = setup(() => null)
		const seen: Completion[] = []
		const errors: unknown[] = []
		engine.events.on('error', (error) => errors.push(error))
		engine.events.once('rpcComplete', (summary) => Object.assign(summary, { api: 'tampered' }))
		const rejection = new Error('observer failed')
		engine.events.on('rpcComplete', async () => {
			throw rejection
		})
		engine.events.on('rpcComplete', (event) => seen.push(event))
		await expect(engine.request({ method: 'eth_call', params: [1n] } as never)).rejects.toThrow(TypeError)
		await expect(engine.rpc(null as never)).rejects.toThrow(TypeError)
		await expect(engine.rpc('{"jsonrpc":"2.0","method":"private"}')).resolves.toBeNull()
		await expect(engine.request({ method: 'eth_call' })).rejects.toThrow('invalid JSON-RPC')
		expect(seen.map(({ api, outcome }) => [api, outcome])).toEqual([
			['rpc', 'no_response'],
			['request', 'invalid_response'],
		])
		expect(seen.every(Object.isFrozen)).toBe(true)
		expect(errors).toEqual([expect.any(TypeError), rejection, rejection])
	})

	it('excludes setup and polling and respects once and off', async () => {
		vi.useFakeTimers()
		const methods: string[] = []
		const engine = createZevmEngine({
			chainId: 1,
			backend: {
				rpc(json) {
					const { id, method } = JSON.parse(json)
					methods.push(method)
					vi.advanceTimersByTime(2)
					return JSON.stringify({ jsonrpc: '2.0', id, result: '0x1' })
				},
				close() {},
			},
		})
		engines.push(engine)
		const once: Completion[] = []
		const all: Completion[] = []
		const collect = (event: Completion) => all.push(event)
		engine.events.once('rpcComplete', (event) => once.push(event))
		engine.events.on('rpcComplete', collect)
		engine.events.on('block', () => {})
		await engine.request({ method: 'eth_gasPrice' })
		expect(methods).toEqual(['eth_chainId', 'eth_blockNumber', 'eth_gasPrice', 'eth_blockNumber'])
		await engine.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')
		engine.events.off('rpcComplete', collect)
		await engine.request({ method: 'eth_gasPrice' })
		expect(once).toEqual([{ api: 'request', outcome: 'success', durationMs: 2 }])
		expect(all).toEqual([...once, { api: 'rpc', outcome: 'success', durationMs: 2 }])
	})

	it('leaves raw responses opaque without a subscriber', async () => {
		const engine = setup(() => 'opaque')
		await engine.ready()
		const parse = vi.spyOn(JSON, 'parse')
		const raw = await engine.rpc('{}')
		expect(parse).not.toHaveBeenCalledWith('opaque')
		expect(raw).toBe('opaque')
	})

	it('delivers deep JSON to every listener, including once, without changing the caller result', async () => {
		// JSON.parse accepts deeper responses than structuredClone or JSON.stringify can copy.
		const deep = `${'['.repeat(20000)}{"__proto__":"own","value":-0}${']'.repeat(20000)}`
		const engine = setup((json) => `{"jsonrpc":"2.0","id":${JSON.parse(json).id},"result":${deep}}`)
		const errors: unknown[] = []
		const seen: string[] = []
		engine.events.on('error', (err) => errors.push(err))
		engine.events.once('request', (copy) => {
			seen.push('first request')
			;(copy.params as unknown[]).length = 0
		})
		engine.events.on('request', (copy) => seen.push(`request ${copy.params?.length}`))
		engine.events.once('response', (copy) => {
			seen.push('first response')
			;(copy.result as unknown[]).length = 0
		})
		const observed: unknown[] = []
		engine.events.on('response', (copy) => observed.push(copy.result))
		const params = JSON.parse(`${'['.repeat(3000)}1${']'.repeat(3000)}`)
		const original = await engine.request({ method: 'deep', params })
		expect(errors).toEqual([])
		expect(seen).toEqual(['first request', 'request 1', 'first response'])
		expect(observed).toHaveLength(1)
		for (let value of [original, observed[0]]) {
			for (let i = 0; i < 20000; i++) value = (value as unknown[])[0]
			expect(Object.hasOwn(value as object, '__proto__')).toBe(true)
			expect((value as { value: number }).value).toBe(-0)
		}
	})

	it.each([true, false])('isolates nested payloads with structuredClone available = %s', async (available) => {
		if (!available) vi.stubGlobal('structuredClone', undefined)
		const request = { method: 'eth_call', params: [{ data: '0x01' }] }
		const result = { values: ['0x02'] }
		const engine = setup((json) => JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(json).id, result }))
		const seen: unknown[] = []
		engine.events.once('request', (copy) => {
			;(copy.params as { data: string }[])[0]!.data = 'changed'
		})
		engine.events.on('request', (copy) => seen.push(copy))
		engine.events.once('response', (copy) => {
			copy.request.method = 'changed'
			;(copy.result as typeof result).values.push('changed')
		})
		engine.events.on('response', (copy) => seen.push(copy))
		expect(await engine.request(request)).toEqual(result)
		expect(seen).toEqual([request, { request, result }])
	})
})
