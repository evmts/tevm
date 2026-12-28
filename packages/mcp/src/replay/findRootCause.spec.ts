import { describe, expect, it } from 'vitest'
import { classifyFailure } from './describeFailure.js'
import { findRootCause } from './findRootCause.js'
import { hardforkForBlock } from './hardforkForBlock.js'
import { sanitizeText } from './sanitizeText.js'
import type { CallFrame } from './types.js'

const frame = (over: Partial<CallFrame>): CallFrame => ({
	type: 'CALL',
	from: `0x${'1'.repeat(40)}`,
	to: `0x${'2'.repeat(40)}`,
	gas: '0x1',
	gasUsed: '0x1',
	input: '0x',
	...over,
})

describe('findRootCause', () => {
	it('returns nothing for a successful call, even with failures inside', () => {
		expect(findRootCause(frame({ calls: [frame({ error: 'execution reverted' })] }))).toBeUndefined()
	})

	it('follows identical error data past a later successful call', () => {
		const inner = frame({ error: 'execution reverted', output: '0x12345678' })
		const root = frame({ error: 'execution reverted', output: '0x12345678', calls: [inner, frame({})] })
		expect(findRootCause(root)).toEqual({ path: [root, inner], masked: false, handled: [] })
	})

	it('blames the caller when a failed call was followed by a successful one', () => {
		const root = frame({
			error: 'execution reverted',
			output: '0xaaaaaaaa',
			calls: [frame({ error: 'out of gas' }), frame({})],
		})
		expect(findRootCause(root)?.path).toEqual([root])
		expect(findRootCause(root)?.handled).toHaveLength(1)
	})

	it('blames a caller that ran out of gas itself, unless its last call used the gas up', () => {
		const rejected = frame({ error: 'execution reverted' })
		const caller = frame({ error: 'out of gas', calls: [rejected] })
		expect(findRootCause(caller)?.path).toEqual([caller])
		const drained = frame({ error: 'out of gas: not enough gas for reentrancy sentry' })
		const starved = frame({ error: 'out of gas', calls: [drained] })
		expect(findRootCause(starved)?.path).toEqual([starved, drained])
	})

	it('handles very deep call trees', () => {
		let node = frame({ error: 'execution reverted', output: '0xdeadbeef' })
		for (let depth = 0; depth < 1024; depth++)
			node = frame({ error: 'execution reverted', output: '0xdeadbeef', calls: [node] })
		expect(findRootCause(node)?.path).toHaveLength(1025)
	})
})

it.each([
	['out of gas', '0x', 'outOfGas'],
	['write protection', '0x', 'writeProtection'],
	['insufficient balance for transfer', '0x', 'insufficientBalance'],
	['invalid jump destination', '0x', 'invalidOpcode'],
	['stack underflow', '0x', 'invalidOpcode'],
	['execution reverted', '0x', 'emptyRevert'],
	['execution reverted', '0xdeadbeef', 'unknownError'],
	['something new', '0x', 'engineError'],
])('classifies "%s" with %s as %s', (error, output, kind) => {
	expect(classifyFailure(frame({ error, output: output as `0x${string}` }), undefined).kind).toBe(kind)
})

it('selects forks from schedules and header fields', () => {
	expect(hardforkForBlock(1, { timestamp: '0x6930b056' }).hardfork).toBe('prague')
	expect(hardforkForBlock(1, { timestamp: '0x6930b057' }).hardfork).toBe('osaka')
	expect(hardforkForBlock(1, { timestamp: '0x1' }).hardfork).toBe('paris')
	expect(hardforkForBlock(8453, { requestsHash: '0x1' })).toEqual({ hardfork: 'osaka', alternates: ['prague'] })
	expect(hardforkForBlock(8453, { parentBeaconBlockRoot: '0x1' }).hardfork).toBe('cancun')
	expect(hardforkForBlock(8453, { withdrawalsRoot: '0x1' }).hardfork).toBe('shanghai')
	expect(hardforkForBlock(8453, {}).hardfork).toBe('berlin')
})

it('selects Polygon forks by block, because its headers do not show them', () => {
	const at = (number: number, chainId = 137) => hardforkForBlock(chainId, { number: `0x${number.toString(16)}` })
	expect(at(99_853_830)).toEqual({ hardfork: 'osaka', alternates: [] })
	expect(at(80_084_799).hardfork).toBe('prague')
	expect(at(1).hardfork).toBe('berlin')
	expect(at(28_899_616, 80002).hardfork).toBe('osaka')
})

it('selects Arbitrum forks by the ArbOS version in the header', () => {
	const at = (version: number) =>
		hardforkForBlock(42161, {
			l1BlockNumber: '0x197e3ee',
			mixHash: `0x0000000000029538000000000197e3ee${version.toString(16).padStart(16, '0')}0001000000000000`,
		})
	expect(at(61)).toEqual({ hardfork: 'osaka', alternates: [] })
	expect([10, 11, 20, 32, 40, 41, 50].map((version) => at(version).hardfork)).toEqual([
		'paris',
		'shanghai',
		'cancun',
		'cancun',
		'prague',
		'prague',
		'osaka',
	])
})

it('cleans text without splitting emoji', () => {
	expect(sanitizeText('a\r\n\tb\u200b\u202ec')).toBe('a b\uFFFD\uFFFDc')
	expect(sanitizeText('😀'.repeat(300), 2)).toBe('😀😀… (300 characters)')
})
