import { readFileSync } from 'node:fs'
import { encodeAbiParameters, keccak256, toHex } from 'viem'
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

	it('estimates and queues an owner-only call with the same default sender', async () => {
		const recipient = '0x000000000000000000000000000000000000000a'
		const call = { session, address: token, signature: 'mint(address,uint256)', args: [recipient, '11'] }
		await expect(executeTool('evm_send_transaction', { ...call, from: alice }, sessions)).rejects.toThrow('only owner')
		const sent = await executeTool('evm_send_transaction', call, sessions)
		expect(sent).toMatchObject({ estimatedGas: expect.any(String), txHash: expect.stringMatching(/^0x/) })
		await executeTool('evm_mine', { session }, sessions)
		expect(await balanceOf(token, recipient)).toBe('11')
	})

	it('preserves both fields of a packed balance with discovery and an explicit slot', async () => {
		const packed = await deploy('PackedToken')
		const key = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [bob, 0n]))
		const read = () => rpc('eth_getStorageAt', [packed, key, 'latest'])
		const initial = toHex(0x123n, { size: 32 })
		expect(await read()).toBe(initial)
		for (const override of [{}, { slot: '0' }]) {
			for (const amount of ['7', '35']) {
				const input = { session, token: packed, holder: bob, amount, ...override }
				await expect(executeTool('evm_deal_erc20', input, sessions)).rejects.toThrow('Could not find')
				expect(await read()).toBe(initial)
			}
		}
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
		spy.mockRestore()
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
