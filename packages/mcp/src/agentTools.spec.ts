import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'
import { toolDefinitions } from './toolDefinitions.js'

const tokenSource = readFileSync(new URL('./__fixtures__/AgentTokens.sol', import.meta.url), 'utf8')

const alice = '0x00000000000000000000000000000000000a11ce'
const bob = '0x0000000000000000000000000000000000000b0b'

describe('agent EVM tools', () => {
	const sessions = createSessionManager()
	let session = ''
	let token = ''
	let vyperToken = ''
	let router = ''

	const deploy = async (contractName: string) => {
		const deployed: any = await executeTool(
			'evm_deploy_contract',
			{ session, source: tokenSource, contractName },
			sessions,
		)
		await executeTool('evm_mine', { session }, sessions)
		return deployed.contractAddress as string
	}
	const balanceOf = async (address: string, of: string) => {
		const read: any = await executeTool(
			'evm_call_contract',
			{ session, address, signature: 'balanceOf(address) view returns (uint256)', args: [of] },
			sessions,
		)
		return read.decodedOutput as string
	}
	const rpc = (method: string, params: unknown[] = []) =>
		sessions.get(session).transport.tevm.request({ method, params } as never) as Promise<unknown>

	beforeAll(async () => {
		session = ((await executeTool('evm_create_session', {}, sessions)) as any).handle
		token = await deploy('PaddedToken')
		vyperToken = await deploy('VyperLayoutToken')
		router = await deploy('Router')
		await executeTool('evm_set_account', { session, address: alice, balance: '1000000000000000000' }, sessions)
	})
	afterAll(async () => {
		await sessions.closeAll()
	})

	it('publishes every new tool with a strict schema', () => {
		const names = toolDefinitions.map((tool) => tool.name)
		for (const name of ['evm_impersonate', 'evm_snapshot', 'evm_revert', 'evm_deal_erc20', 'evm_simulate_bundle']) {
			expect(names).toContain(name)
		}
		const trace = toolDefinitions.find((tool) => tool.name === 'evm_trace_call') as any
		expect(trace.inputSchema.properties.tracer.enum).toEqual(['structLogger', 'callTracer', 'prestateTracer'])
	})

	it('impersonates an address and stops impersonating it', async () => {
		const send = () => rpc('eth_sendTransaction', [{ from: alice, to: bob, value: '0x1', gas: '0x5208' }])
		await expect(send()).rejects.toThrow()
		expect(await executeTool('evm_impersonate', { session, address: alice }, sessions)).toEqual({
			address: alice,
			impersonating: true,
		})
		expect(await send()).toMatch(/^0x[0-9a-f]{64}$/)
		await executeTool('evm_mine', { session }, sessions)
		const stopped = await executeTool('evm_impersonate', { session, address: alice, action: 'stop' }, sessions)
		expect(stopped).toEqual({ address: alice, impersonating: false })
		await expect(send()).rejects.toThrow()
	})

	it('reverts state, blocks, and the txpool to a snapshot exactly once', async () => {
		const snap: any = await executeTool('evm_snapshot', { session }, sessions)
		expect(snap.snapshotId).toMatch(/^0x[0-9a-f]+$/)
		await executeTool('evm_deal_erc20', { session, token, holder: bob, amount: '77' }, sessions)
		await executeTool('evm_mine', { session, blockCount: 3 }, sessions)
		expect(await balanceOf(token, bob)).toBe('77')
		const reverted: any = await executeTool('evm_revert', { session, snapshotId: snap.snapshotId }, sessions)
		expect(reverted).toMatchObject({ reverted: true, blockNumber: snap.blockNumber })
		expect(await balanceOf(token, bob)).toBe('0')
		const again: any = await executeTool('evm_revert', { session, snapshotId: snap.snapshotId }, sessions)
		expect(again.reverted).toBe(false)
		await expect(executeTool('evm_revert', { session, snapshotId: 'latest' }, sessions)).rejects.toThrow()
		await expect(executeTool('evm_revert', { session, snapshotId: `0x${'f'.repeat(17)}` }, sessions)).rejects.toThrow(
			/64-bit hex snapshot id/,
		)
		const unknown: any = await executeTool('evm_revert', { session, snapshotId: `0x${'f'.repeat(16)}` }, sessions)
		expect(unknown).toMatchObject({ reverted: false, note: expect.stringMatching(/evicted/) })
	})

	it('bounds amounts to uint256 and deals the maximum balance twice', async () => {
		const max = (2n ** 256n - 1n).toString()
		await expect(
			executeTool('evm_deal_erc20', { session, token, holder: bob, amount: (2n ** 256n).toString() }, sessions),
		).rejects.toThrow(/uint256/)
		const first: any = await executeTool('evm_deal_erc20', { session, token, holder: bob, amount: max }, sessions)
		expect(first.balance).toBe(max)
		const again: any = await executeTool('evm_deal_erc20', { session, token, holder: bob, amount: max }, sessions)
		expect(again).toMatchObject({ previousBalance: max, balance: max })
		await executeTool('evm_deal_erc20', { session, token, holder: bob, amount: '0' }, sessions)
	})

	it('deals ERC-20 balances held in a non-zero mapping slot', async () => {
		const dealt: any = await executeTool('evm_deal_erc20', { session, token, holder: alice, amount: '1000' }, sessions)
		expect(dealt).toMatchObject({ method: 'accessList', previousBalance: '0', balance: '1000' })
		expect(await balanceOf(token, alice)).toBe('1000')
		const same: any = await executeTool('evm_deal_erc20', { session, token, holder: alice, amount: '1000' }, sessions)
		expect(same.storageKey).toBe(dealt.storageKey)
		const override: any = await executeTool(
			'evm_deal_erc20',
			{ session, token, holder: alice, amount: '500', slot: '3' },
			sessions,
		)
		expect(override).toMatchObject({
			method: 'override',
			mappingSlot: '3',
			layout: 'solidity',
			storageKey: dealt.storageKey,
		})
		expect(await balanceOf(token, alice)).toBe('500')
		await expect(
			executeTool('evm_deal_erc20', { session, token, holder: alice, amount: '1', slot: '9' }, sessions),
		).rejects.toThrow(/Check the slot/)
	})

	it('probes Solidity and Vyper mapping layouts when the access list is unavailable', async () => {
		const boundary = await deploy('LastSlotToken')
		const engine = sessions.get(session).transport.tevm
		const native = engine.request.bind(engine)
		const spy = vi
			.spyOn(engine, 'request')
			.mockImplementation((payload: any) =>
				payload.method === 'eth_createAccessList' ? Promise.reject(new Error('unsupported')) : native(payload),
			)
		const dealt: any = await executeTool(
			'evm_deal_erc20',
			{ session, token: vyperToken, holder: bob, amount: '9' },
			sessions,
		)
		const padded: any = await executeTool('evm_deal_erc20', { session, token, holder: bob, amount: '8' }, sessions)
		const last = await executeTool('evm_deal_erc20', { session, token: boundary, holder: bob, amount: '7' }, sessions)
		const ambiguous = { session, token: boundary, holder: '0x0000000000000000000000000000000000000014', amount: '8' }
		const probed = await executeTool('evm_deal_erc20', ambiguous, sessions)
		const explicit = await executeTool('evm_deal_erc20', { ...ambiguous, amount: '9', slot: '20' }, sessions)
		spy.mockRestore()
		expect(probed).toMatchObject({ method: 'probe', mappingSlot: '20', balance: '8' })
		expect(explicit).toMatchObject({ method: 'override', mappingSlot: '20', balance: '9' })
		expect(probed).not.toHaveProperty('layout')
		expect(explicit).not.toHaveProperty('layout')
		expect(last).toMatchObject({ method: 'probe', mappingSlot: '20', layout: 'solidity', balance: '7' })
		expect(dealt).toMatchObject({ method: 'probe', mappingSlot: '5', layout: 'vyper', balance: '9' })
		expect(padded).toMatchObject({ method: 'probe', mappingSlot: '3', layout: 'solidity', balance: '8' })
		await expect(
			executeTool('evm_deal_erc20', { session, token: router, holder: bob, amount: '1' }, sessions),
		).rejects.toThrow(/does not answer balanceOf/)
	})

	it('reports a token whose balance slot cannot be found', async () => {
		const constant = `contract Fixed { function balanceOf(address) external pure returns (uint256) { return 4; } }`
		const fixed: any = await executeTool('evm_deploy_contract', { session, source: constant }, sessions)
		await executeTool('evm_mine', { session }, sessions)
		await expect(
			executeTool('evm_deal_erc20', { session, token: fixed.contractAddress, holder: bob, amount: '4' }, sessions),
		).rejects.toThrow(/Pass the balances mapping slot explicitly/)
	}, 60_000)
})
