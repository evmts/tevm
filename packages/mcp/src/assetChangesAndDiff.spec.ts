import { describe, expect, it } from 'vitest'
import { collectAssetChanges } from './collectAssetChanges.js'
import { diffAccountState } from './diffAccountState.js'
import { netAssetChanges } from './netAssetChanges.js'

const token = '0x1111111111111111111111111111111111111111'
const a = '0x000000000000000000000000000000000000000A'
const b = '0x000000000000000000000000000000000000000b'
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const word = (hex: string) => `0x${hex.replace(/^0x/, '').padStart(64, '0')}`

describe('collectAssetChanges', () => {
	it('keeps ERC-20 transfers and native value, and skips ERC-721 and malformed logs', () => {
		const logs = [
			{ address: token, topics: [transferTopic, word(a), word(b)], data: word('2a') },
			{ address: token, topics: [transferTopic, word(a), word(b), word('1')], data: '0x' },
			{ address: token, topics: [word('1234'), word(a), word(b)], data: word('1') },
			{ address: token, topics: [transferTopic, word(a), word(b)], data: '0x01' },
			{ address: token, topics: [transferTopic, word(a), word(b)], data: `0x${'z'.repeat(64)}` },
			{ address: token, topics: [transferTopic, '0xnot-a-topic', word(b)], data: word('1') },
			{ address: '0xbad', topics: [transferTopic, word(a), word(b)], data: word('1') },
		]
		expect(collectAssetChanges({ from: a, to: b, value: 3n, success: true, logs })).toEqual([
			{
				token: 'ETH',
				from: '0x000000000000000000000000000000000000000A',
				to: '0x000000000000000000000000000000000000000b',
				amount: 3n,
			},
			{
				token,
				from: '0x000000000000000000000000000000000000000A',
				to: '0x000000000000000000000000000000000000000b',
				amount: 42n,
			},
		])
		expect(collectAssetChanges({ from: a, to: b, value: 3n, success: false, logs })).toEqual([])
		expect(collectAssetChanges({ from: a, value: 3n, success: true, logs: [] })).toEqual([])
	})
})

describe('netAssetChanges', () => {
	it('sums signed deltas per token and holder and drops zero totals', () => {
		expect(
			netAssetChanges([
				{ token, from: a, to: b, amount: 5n },
				{ token, from: b, to: a, amount: 5n },
				{ token: 'ETH', from: a, to: b, amount: 2n },
			]),
		).toEqual([
			{ token: 'ETH', holder: a, delta: -2n },
			{ token: 'ETH', holder: b, delta: 2n },
		])
	})
})

describe('diffAccountState', () => {
	it('keeps changed accounts in pre and changed fields in post', () => {
		const pre = {
			[a]: { balance: '0x10', nonce: 1, storage: { '0x00': word('1'), '0x01': word('2') } },
			[b]: { balance: '0x0', nonce: 0 },
			[token]: { balance: '0x0', nonce: 0, code: '0x6000' },
			'0x0000000000000000000000000000000000000c0d': { balance: '0x0', nonce: 0 },
		}
		const post = {
			[a]: { balance: '0x0f', nonce: 2, storage: { '0x00': word('1'), '0x01': word('3') } },
			[b]: { balance: '0x0', nonce: 0 },
			[token]: { balance: '0x0', nonce: 0 },
		}
		expect(diffAccountState(pre, post)).toEqual({
			pre: { [a]: pre[a], [token]: pre[token] },
			post: { [a]: { balance: '0x0f', nonce: 2, storage: { '0x01': word('3') } }, [token]: { code: '0x' } },
		})
	})
})
