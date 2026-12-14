import { readFileSync } from 'node:fs'
import { encodeErrorResult, encodeFunctionData, parseAbi, toHex } from 'viem'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileSolidity } from './compileSolidity.js'
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'
import { SnapshotRestoreError } from './SnapshotRestoreError.js'

const tokenSource = readFileSync(new URL('./__fixtures__/AgentTokens.sol', import.meta.url), 'utf8')
const alice = '0x00000000000000000000000000000000000A11cE'
const bob = '0x0000000000000000000000000000000000000B0b'
const carol = '0x00000000000000000000000000000000000000AB'

describe('evm_simulate_bundle and evm_trace_call tracers', () => {
	const sessions = createSessionManager()
	let session = ''
	let token = ''
	let router = ''
	let deployer = ''
	const tokenAbi = compileSolidity({ source: tokenSource, contractName: 'PaddedToken' }).abi
	const transfer = (to: string, amount: string) => ({
		to: token,
		from: alice,
		abi: tokenAbi,
		functionName: 'transfer',
		args: [to, amount],
	})
	const balanceOf = async (of: string) =>
		(
			(await executeTool(
				'evm_call_contract',
				{ session, address: token, signature: 'balanceOf(address) view returns (uint256)', args: [of] },
				sessions,
			)) as any
		).decodedOutput
	const engine = () => sessions.get(session).transport.tevm

	beforeAll(async () => {
		session = ((await executeTool('evm_create_session', {}, sessions)) as any).handle
		for (const name of ['PaddedToken', 'Router']) {
			const deployed: any = await executeTool(
				'evm_deploy_contract',
				{ session, source: tokenSource, contractName: name },
				sessions,
			)
			await executeTool('evm_mine', { session }, sessions)
			if (name === 'PaddedToken') token = deployed.contractAddress
			else router = deployed.contractAddress
		}
		await executeTool('evm_set_account', { session, address: alice, balance: '1000000000000000000' }, sessions)
		await executeTool('evm_deal_erc20', { session, token, holder: alice, amount: '100' }, sessions)
		await executeTool('evm_deal_erc20', { session, token, holder: router, amount: '50' }, sessions)
		deployer = ((await engine().request({ method: 'eth_accounts' } as never)) as string[])[0] as string
	})
	afterAll(async () => {
		await sessions.closeAll()
	})

	it('simulates ordered calls with receipts, decoded reverts, and transfers, then restores state', async () => {
		await executeTool(
			'evm_send_transaction',
			{ session, address: token, signature: 'mint(address,uint256)', args: [bob, '1'], from: deployer },
			sessions,
		)
		const before: any = await executeTool('evm_get_block', { session }, sessions)
		const pendingBefore: any = await executeTool('evm_get_txpool', { session }, sessions)
		const result: any = await executeTool(
			'evm_simulate_bundle',
			{
				session,
				calls: [
					transfer(bob, '40'),
					transfer(bob, '100'),
					{ from: bob, to: alice, value: '5' },
					{ data: compileSolidity({ source: tokenSource, contractName: 'Router' }).bytecode },
				],
			},
			sessions,
		).catch((error) => error)
		expect(result).toBeInstanceOf(Error)
		expect(String(result.message)).toMatch(/data, abi, or signature/)

		const bundle: any = await executeTool(
			'evm_simulate_bundle',
			{
				session,
				calls: [
					transfer(bob, '40'),
					transfer(bob, '100'),
					{ from: alice, to: bob, data: '0x', value: '5' },
					{ data: compileSolidity({ source: tokenSource, contractName: 'Router' }).bytecode },
					{ to: token, signature: 'outOfBounds() returns (uint256)' },
				],
			},
			sessions,
		)
		expect(bundle).toMatchObject({ stateReverted: true, allSucceeded: false, executedCalls: 5 })
		const [sent, failed, ether, created, panicked] = bundle.results
		expect(sent).toMatchObject({ status: 'success', decodedOutput: true })
		expect(sent.assetChanges).toEqual([{ token: expect.stringMatching(/^0x/), from: alice, to: bob, amount: '40' }])
		expect(sent.logs).toHaveLength(1)
		expect(failed).toMatchObject({ status: 'reverted', revertReason: 'InsufficientBalance: 60, 100', assetChanges: [] })
		expect(BigInt(failed.gasUsed)).toBeGreaterThan(21000n)
		expect(ether.assetChanges).toEqual([{ token: 'ETH', from: alice, to: bob, amount: '5' }])
		expect(created.contractAddress).toMatch(/^0x[0-9a-fA-F]{40}$/)
		expect(panicked).toMatchObject({ status: 'reverted', revertReason: 'Panic: 50' })
		expect(BigInt(bundle.totalGasUsed)).toBeGreaterThan(0n)
		expect(bundle.netAssetChanges).toEqual(
			expect.arrayContaining([
				{ token: 'ETH', holder: bob, delta: '5' },
				{ token: expect.stringMatching(/^0x/), holder: alice, delta: '-40' },
			]),
		)

		expect(await balanceOf(alice)).toBe('100')
		expect(await balanceOf(bob)).toBe('0')
		expect(((await executeTool('evm_get_block', { session }, sessions)) as any).hash).toBe(before.hash)
		expect(await executeTool('evm_get_txpool', { session }, sessions)).toEqual(pendingBefore)
		await executeTool('evm_mine', { session }, sessions)
		expect(await balanceOf(bob)).toBe('1')
	})

	it('decodes output and reverts from the mined block, including a change of status after the parent', async () => {
		const head = BigInt((await engine().request({ method: 'eth_blockNumber' })) as string)
		const abi = parseAbi(['error Denied()', 'function number() returns (uint256)'])
		const data = encodeErrorResult({ abi, errorName: 'Denied' })
		const gate = '0x0000000000000000000000000000000000000123'
		const logger = '0x0000000000000000000000000000000000000124'
		const code = `0x4360${toHex(head + 1n, { size: 1 }).slice(2)}14600857005b63${data.slice(2)}6000526004601cfd`
		await engine().request({ method: 'anvil_setCode', params: [gate, code] })
		await engine().request({ method: 'anvil_setCode', params: [logger, '0x4360005260206000a060206000f3'] })
		const calls = [gate, logger].map((to) => ({ to, abi, functionName: 'number', gasLimit: '100000' }))
		const bundle = await executeTool('evm_simulate_bundle', { session, calls }, sessions)
		const word = toHex(head + 2n, { size: 32 })
		expect(bundle).toMatchObject({
			results: [
				{ status: 'reverted', blockNumber: String(head + 1n), returnData: data, revertReason: 'Denied' },
				{
					status: 'success',
					blockNumber: String(head + 2n),
					returnData: word,
					decodedOutput: String(head + 2n),
					logs: [{ data: word }],
				},
			],
		})
		expect(await engine().request({ method: 'eth_blockNumber' })).toBe(toHex(head))
	})

	it('keeps receipt data but omits decoded output when the mined trace is unavailable', async () => {
		const native = engine().request.bind(engine())
		const spy = vi
			.spyOn(engine(), 'request')
			.mockImplementation((payload: any) =>
				payload.method === 'debug_traceTransaction' ? Promise.reject(new Error('unavailable')) : native(payload),
			)
		try {
			const bundle: any = await executeTool('evm_simulate_bundle', { session, calls: [transfer(bob, '1')] }, sessions)
			expect(bundle.results[0]).toMatchObject({ status: 'success', returnData: null })
			expect(bundle.results[0].decodedOutput).toBeUndefined()
			expect(bundle.results[0].logs).toHaveLength(1)
		} finally {
			spy.mockRestore()
		}
	})

	it('stops at the first revert when asked', async () => {
		const bundle: any = await executeTool(
			'evm_simulate_bundle',
			{ session, stopOnRevert: true, calls: [transfer(bob, '1000'), transfer(bob, '1')] },
			sessions,
		)
		expect(bundle).toMatchObject({ allSucceeded: false, executedCalls: 1 })
		const ok: any = await executeTool('evm_simulate_bundle', { session, calls: [transfer(bob, '1')] }, sessions)
		expect(ok.allSucceeded).toBe(true)
	})

	it('keeps structLogger as the default and decodes custom errors and panics', async () => {
		const trace: any = await executeTool(
			'evm_trace_call',
			{ session, address: token, abi: tokenAbi, functionName: 'transfer', args: [bob, '5'], from: bob },
			sessions,
		)
		expect(trace).toMatchObject({ tracer: 'structLogger', failed: true, revertReason: 'InsufficientBalance: 1, 5' })
		const panic: any = await executeTool(
			'evm_trace_call',
			{ session, address: token, signature: 'outOfBounds()', tracer: 'structLogger' },
			sessions,
		)
		expect(panic.revertReason).toBe('Panic: 50')
	})

	it('returns a callTracer tree for nested calls', async () => {
		const trace: any = await executeTool(
			'evm_trace_call',
			{
				session,
				address: router,
				signature: 'forward(address,address,uint256)',
				args: [token, bob, '1'],
				from: alice,
				tracer: 'callTracer',
			},
			sessions,
		)
		expect(['native', 'snapshotReplay']).toContain(trace.source)
		expect(trace.failed).toBe(false)
		expect(trace.result.calls[0].to.toLowerCase()).toBe(token.toLowerCase())
		const reverted: any = await executeTool(
			'evm_trace_call',
			{
				session,
				address: token,
				abi: tokenAbi,
				functionName: 'transfer',
				args: [bob, '500'],
				from: alice,
				tracer: 'callTracer',
				gasLimit: '200000',
			},
			sessions,
		)
		expect(reverted).toMatchObject({ failed: true, revertReason: 'InsufficientBalance: 100, 500' })
		expect(await balanceOf(bob)).toBe('1')
	})

	it.each([
		{ tracer: 'callTracer' },
		{ tracer: 'prestateTracer', diffMode: false },
		{ tracer: 'prestateTracer', diffMode: true },
	])('reports native ABI reverts for %j', async (options) => {
		const call = { session, address: token, abi: tokenAbi, functionName: 'transfer', args: [bob, '500'], from: alice }
		const trace = await executeTool('evm_trace_call', { ...call, ...options }, sessions)
		expect(trace).toMatchObject({ source: 'native', failed: true, revertReason: 'InsufficientBalance: 100, 500' })
	})

	it('keeps prestate but reports unknown status if a matching call trace is unavailable', async () => {
		const native = engine().request.bind(engine())
		const blocks: string[] = []
		const spy = vi.spyOn(engine(), 'request').mockImplementation((payload: any) => {
			if (payload.method === 'debug_traceCall') {
				blocks.push(payload.params[1])
				if (payload.params[2].tracer === 'callTracer') return Promise.reject(new Error('Invalid params'))
			}
			return native(payload)
		})
		try {
			const head = await native({ method: 'eth_blockNumber' })
			const trace = await executeTool(
				'evm_trace_call',
				{ session, address: token, signature: 'totalSupply()', tracer: 'prestateTracer' },
				sessions,
			)
			expect(trace).toMatchObject({ source: 'native', failed: null, result: expect.any(Object) })
			expect(blocks).toEqual([head, head])
		} finally {
			spy.mockRestore()
		}
	})

	it('returns prestate and diffMode state for touched accounts', async () => {
		const call = { session, address: token, abi: tokenAbi, functionName: 'transfer', args: [bob, '7'], from: alice }
		const pre: any = await executeTool('evm_trace_call', { ...call, tracer: 'prestateTracer' }, sessions)
		const tokenKey = Object.keys(pre.result).find((address) => address === token.toLowerCase()) as string
		expect(Object.keys(pre.result[tokenKey].storage).length).toBeGreaterThanOrEqual(2)
		expect(pre.result[alice.toLowerCase()].balance).toMatch(/^0x/)
		const diff: any = await executeTool(
			'evm_trace_call',
			{ ...call, tracer: 'prestateTracer', diffMode: true },
			sessions,
		)
		expect(diff.diffMode).toBe(true)
		const changed = Object.values(diff.result.post[tokenKey].storage as Record<string, string>).map((v) => BigInt(v))
		expect(changed.sort()).toEqual([7n + 1n, 100n - 7n].sort())
		expect(diff.result.post[alice.toLowerCase()].nonce).toBe(1)
		// The replay is fee-free like debug_traceCall, so the sender's balance does not move.
		expect(diff.result.post[alice.toLowerCase()].balance).toBeUndefined()
		expect(await balanceOf(bob)).toBe('1')
	})

	it('simulates and replays calls from a sender with no ETH', async () => {
		const ethBalance = () => engine().request({ method: 'eth_getBalance', params: [carol, 'latest'] } as never)
		expect(BigInt((await ethBalance()) as string)).toBe(0n)
		const bundle: any = await executeTool(
			'evm_simulate_bundle',
			{
				session,
				calls: [
					{ from: carol, to: bob, data: '0x' },
					{ ...transfer(bob, '0'), from: carol },
				],
			},
			sessions,
		)
		expect(bundle).toMatchObject({ allSucceeded: true, executedCalls: 2 })
		const call = { session, address: router, signature: 'forward(address,address,uint256)', args: [token, bob, '0'] }
		const tree: any = await executeTool('evm_trace_call', { ...call, from: carol, tracer: 'callTracer' }, sessions)
		expect(tree).toMatchObject({ failed: false })
		expect(['native', 'snapshotReplay']).toContain(tree.source)
		const diff: any = await executeTool(
			'evm_trace_call',
			{ ...call, from: carol, tracer: 'prestateTracer', diffMode: true },
			sessions,
		)
		expect(diff).toMatchObject({ failed: false })
		expect(['native', 'snapshotReplay']).toContain(diff.source)
		expect(diff.result.post[carol.toLowerCase()]).toEqual({ nonce: 1 })
		expect(BigInt((await ethBalance()) as string)).toBe(0n)
	})

	it('falls back to snapshotReplay when native callTracer and prestateTracer are unavailable', async () => {
		const native = engine().request.bind(engine())
		const spy = vi
			.spyOn(engine(), 'request')
			.mockImplementation((payload: any) =>
				payload.method === 'debug_traceCall' && payload.params[2]?.tracer
					? Promise.reject(Object.assign(new Error('Invalid params'), { code: -32602 }))
					: native(payload),
			)
		try {
			const call = { session, address: router, signature: 'forward(address,address,uint256)', args: [token, bob, '5'] }
			const tree: any = await executeTool('evm_trace_call', { ...call, from: alice, tracer: 'callTracer' }, sessions)
			expect(tree).toMatchObject({ source: 'snapshotReplay', failed: false })
			const pre: any = await executeTool('evm_trace_call', { ...call, from: alice, tracer: 'prestateTracer' }, sessions)
			expect(pre).toMatchObject({ source: 'snapshotReplay', failed: false })
			const diff: any = await executeTool(
				'evm_trace_call',
				{ ...call, from: carol, tracer: 'prestateTracer', diffMode: true },
				sessions,
			)
			expect(diff).toMatchObject({ source: 'snapshotReplay', failed: false })
			const reverted: any = await executeTool(
				'evm_trace_call',
				{
					session,
					address: token,
					abi: tokenAbi,
					functionName: 'transfer',
					args: [bob, '500'],
					from: alice,
					tracer: 'callTracer',
				},
				sessions,
			)
			expect(reverted).toMatchObject({ source: 'snapshotReplay', failed: true })
			expect(await balanceOf(bob)).toBe('1')
		} finally {
			spy.mockRestore()
		}
	})

	it('uses a native tracer result when the engine supports it', async () => {
		const native = engine().request.bind(engine())
		const output = encodeFunctionData({ abi: parseAbi(['function f()']), functionName: 'f' })
		const spy = vi.spyOn(engine(), 'request').mockImplementation((payload: any) =>
			payload.method === 'debug_traceCall' && payload.params[2]?.tracer
				? Promise.resolve({
						type: 'CALL',
						error: 'execution reverted',
						output: encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['hi'] }),
					})
				: native(payload),
		)
		const trace: any = await executeTool(
			'evm_trace_call',
			{ session, address: token, data: output, tracer: 'callTracer' },
			sessions,
		)
		spy.mockRestore()
		expect(trace).toMatchObject({ source: 'native', failed: true, revertReason: 'Error: hi' })
	})

	it('returns a diagnostic instead of throwing when no tracer path works', async () => {
		const native = engine().request.bind(engine())
		const spy = vi
			.spyOn(engine(), 'request')
			.mockImplementation((payload: any) =>
				payload.method === 'debug_traceTransaction' ||
				(payload.method === 'debug_traceCall' && payload.params[2]?.tracer)
					? Promise.reject(new Error('Invalid params'))
					: native(payload),
			)
		const trace: any = await executeTool(
			'evm_trace_call',
			{ session, address: token, signature: 'totalSupply()', tracer: 'callTracer' },
			sessions,
		)
		spy.mockRestore()
		expect(trace).toMatchObject({ source: 'unavailable', supported: false })
		expect(trace.diagnostic).toMatch(/does not support callTracer \(Invalid params\).*replay failed: Invalid params/)
	})

	it('replays only when the engine rejects the tracer, not the call', async () => {
		const native = engine().request.bind(engine())
		const traced = (reject: (payload: any) => unknown) => {
			const spy = vi
				.spyOn(engine(), 'request')
				.mockImplementation((payload: any) => (reject(payload) ? Promise.reject(reject(payload)) : native(payload)))
			return executeTool(
				'evm_trace_call',
				{ session, address: token, signature: 'totalSupply()', tracer: 'callTracer' },
				sessions,
			).finally(() => spy.mockRestore())
		}
		const tracerCall = (payload: any) => payload.method === 'debug_traceCall' && payload.params[2]?.tracer
		await expect(traced((p) => tracerCall(p) && new Error('engine crashed'))).rejects.toThrow('engine crashed')
		const badParams = Object.assign(new Error('bad call'), { code: -32602 })
		await expect(traced((p) => (tracerCall(p) || p.method === 'eth_call') && badParams)).rejects.toThrow('bad call')
	})

	it('rethrows a failed snapshot restore instead of reporting an unsupported tracer', async () => {
		const native = engine().request.bind(engine())
		const spy = vi.spyOn(engine(), 'request').mockImplementation((payload: any) => {
			if (payload.method === 'debug_traceCall' && payload.params[2]?.tracer)
				return Promise.reject(new Error('Invalid params'))
			return payload.method === 'evm_revert' ? native(payload).then(() => false) : native(payload)
		})
		const trace = executeTool(
			'evm_trace_call',
			{ session, address: token, signature: 'totalSupply()', tracer: 'prestateTracer' },
			sessions,
		)
		await expect(trace.finally(() => spy.mockRestore())).rejects.toThrow(SnapshotRestoreError)
	})
})
