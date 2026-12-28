import { expect, it } from 'vitest'
import { chainGas } from './chainGas.js'
import type { ReplayOutcome } from './types.js'

const transaction = { from: `0x${'1'.repeat(40)}`, data: '0x', value: '0x0', gas: '0x1' } as const
const outcome = { status: 'reverted', gasUsed: '0x5208', returnData: '0x', logs: [] } satisfies ReplayOutcome
const steps = [
	{ op: 'SLOAD', gasCost: 2_100 },
	{ op: 'SLOAD', gasCost: 100 },
	{ op: 'SSTORE', gasCost: 22_100 },
	{ op: 'SSTORE', gasCost: 2_900 },
	{ op: 'SSTORE', gasCost: 5_000 },
	{ op: 'ADD', gasCost: 2_100 },
]
const price = (chainId: number, number: number, postingGas?: bigint, gas = 100_000) => {
	const requests: string[] = []
	const engine = {
		request: async (method: string) => {
			requests.push(method)
			return { structLogs: steps }
		},
		close: () => undefined,
	}
	const block = { number: `0x${number.toString(16)}` } as never
	return chainGas(
		engine,
		{ chainId, block, ...(postingGas ? { postingGas } : {}) },
		{ ...transaction, gas: `0x${gas.toString(16)}` },
		outcome,
	).then((gas) => ({
		gas,
		requests,
	}))
}

it('adds what Polygon charges for cold storage since the Chicago fork', async () => {
	expect((await price(137, 87_218_600)).gas).toBe(3_360n + 840n - 840n)
	expect((await price(80002, 38_358_000)).gas).toBe(3_360n)
})

it('adds nothing, and traces nothing, on other chains and earlier blocks', async () => {
	expect(await price(137, 87_218_599)).toEqual({ gas: 0n, requests: [] })
	expect(await price(1, 99_000_000)).toEqual({ gas: 0n, requests: [] })
	expect(await price(42161, 99_000_000, 7n)).toEqual({ gas: 7n, requests: [] })
})

it('never adds more than the gas limit leaves', async () => {
	expect((await price(137, 99_000_000, undefined, 21_100)).gas).toBe(100n)
	expect((await price(137, 99_000_000, undefined, 21_000)).gas).toBe(0n)
})
