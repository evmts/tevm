import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
	DEFAULT_TRANSFER_EVENT_ABI,
	FALLBACK_ERC20_ABI,
	loadCliAbi,
	loadCliJsonArray,
	parseBlockIdentifier,
	parseBlockSelection,
	parseCliJsonArgs,
	parseCliJsonRecord,
	parseEnvBoolean,
	parseNonNegativeSafeInt,
	parseOptionalBigInt,
	parseStorageWord,
	resolveCliEventAbi,
} from './cli-parsers.js'

describe('CLI strict option and payload parsers', () => {
	it('parses environment booleans strictly', () => {
		expect(parseEnvBoolean(undefined, true)).toBe(true)
		expect(parseEnvBoolean('', false)).toBe(false)
		expect(parseEnvBoolean('true', false)).toBe(true)
		expect(parseEnvBoolean('1', false)).toBe(true)
		expect(parseEnvBoolean('false', true)).toBe(false)
		expect(parseEnvBoolean('0', true)).toBe(false)
		expect(parseEnvBoolean(' TRUE ', false)).toBe(true)
		expect(parseEnvBoolean('maybe', true)).toBe(true)
	})

	it('parses non-negative safe integers from numbers and decimal env strings', () => {
		expect(parseNonNegativeSafeInt(0, 'blockCount')).toBe(0)
		expect(parseNonNegativeSafeInt(10, 'blockCount')).toBe(10)
		expect(parseNonNegativeSafeInt('10', 'blockCount')).toBe(10)
		expect(parseNonNegativeSafeInt(' 42 ', 'interval')).toBe(42)

		for (const bad of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1, '0x10', '-5', '12.3', 'abc', '', {}]) {
			expect(() => parseNonNegativeSafeInt(bad, 'blockCount')).toThrow(/Invalid blockCount/)
		}
	})

	it('parses optional BigInt quantities from decimal, hex, number, and bigint', () => {
		expect(parseOptionalBigInt(undefined, 'value')).toBeUndefined()
		expect(parseOptionalBigInt('', 'value')).toBeUndefined()
		expect(parseOptionalBigInt(0n, 'value')).toBe(0n)
		expect(parseOptionalBigInt(42, 'value')).toBe(42n)
		expect(parseOptionalBigInt('1000000000000000001', 'value')).toBe(1000000000000000001n)
		expect(parseOptionalBigInt('0xde0b6b3a7640000', 'value')).toBe(1_000_000_000_000_000_000n)

		for (const bad of [-1n, -1, 1.5, 'not-a-num', '-10', '0xzz', {}]) {
			expect(() => parseOptionalBigInt(bad, 'value')).toThrow(/Invalid value/)
		}
	})

	it('parses block tags and block numbers strictly', () => {
		for (const tag of ['latest', 'earliest', 'pending', 'safe', 'finalized']) {
			expect(parseBlockIdentifier(tag)).toBe(tag)
		}
		expect(parseBlockIdentifier('12345')).toBe(12345n)
		expect(parseBlockIdentifier('0x10')).toBe(16n)
		expect(parseBlockIdentifier(7n)).toBe(7n)
		expect(parseBlockIdentifier(undefined)).toBeUndefined()
		expect(() => parseBlockIdentifier('not-a-tag')).toThrow(/Invalid block identifier/)
		expect(() => parseBlockIdentifier(-1n)).toThrow(/Invalid block identifier/)
	})

	it('selects exactly one block field without rounding large heights', () => {
		let seed = 0x2246534c
		for (let trial = 0; trial < 96; trial++) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			const blockNumber = (BigInt(seed) << 32n) | BigInt(2 * trial + 1)
			for (const input of [blockNumber, blockNumber.toString(), ` 0x${blockNumber.toString(16)} `]) {
				expect(parseBlockSelection(input)).toStrictEqual({ blockNumber })
			}
		}
		for (const blockTag of ['latest', 'earliest', 'pending', 'safe', 'finalized']) {
			expect(parseBlockSelection(` ${blockTag} `)).toStrictEqual({ blockTag })
		}
		for (const missing of [undefined, null, '']) expect(parseBlockSelection(missing)).toStrictEqual({})
		expect(parseBlockSelection('0x0')).toStrictEqual({ blockNumber: 0n })
		expect(() => parseBlockSelection('1.5')).toThrow(/Invalid block identifier/)
	})

	it('parses JSON args arrays while rejecting unsafe >53-bit unquoted integers', () => {
		expect(parseCliJsonArgs(undefined)).toEqual([])
		expect(parseCliJsonArgs('')).toEqual([])
		expect(parseCliJsonArgs('   ')).toEqual([])
		expect(parseCliJsonArgs('["hello", 42, "1000000000000000001"]')).toEqual(['hello', 42, '1000000000000000001'])
		expect(() => parseCliJsonArgs('[1000000000000000001]')).toThrow(/Unsafe integer/)
		expect(() => parseCliJsonArgs('{"not":"array"}')).toThrow(/must be a JSON array/)
		expect(() => parseCliJsonArgs('[invalid')).toThrow(/Invalid args JSON/)
	})

	it('parses JSON key-value records for --state-diff', () => {
		expect(parseCliJsonRecord(undefined, 'stateDiff')).toBeUndefined()
		expect(parseCliJsonRecord('{"0x0":"0x1"}', 'stateDiff')).toEqual({ '0x0': '0x1' })
		expect(Object.entries(parseCliJsonRecord('{"__proto__":"0x1"}', 'stateDiff') ?? {})).toEqual([['__proto__', '0x1']])
		expect(() => parseCliJsonRecord('[]', 'stateDiff')).toThrow(/must be a JSON object/)
		expect(() => parseCliJsonRecord('{"0x0":123}', 'stateDiff')).toThrow(/must be a string/)
		expect(() => parseCliJsonRecord('{bad', 'stateDiff')).toThrow(/Invalid stateDiff JSON/)
	})

	it('parses 32-byte storage words unambiguously (requiring 0x for hex)', () => {
		expect(parseStorageWord('0x0', 'slot')).toBe(`0x${'0'.repeat(64)}`)
		expect(parseStorageWord('42', 'value')).toBe(`0x${'0'.repeat(62)}2a`)
		expect(parseStorageWord('0x123a', 'value')).toBe(`0x${'0'.repeat(60)}123a`)
		// Unprefixed hex like "123a" must NOT be ambiguously accepted
		expect(() => parseStorageWord('123a', 'value')).toThrow(/0x-prefixed hexadecimal/)
		expect(() => parseStorageWord(`0x${'f'.repeat(65)}`, 'value')).toThrow(/longer than 32 bytes/)
		expect(() => parseStorageWord('0x', 'value')).toThrow(/0x-prefixed hexadecimal/)
	})

	it('loads JSON arrays and ABIs from inline strings and files and resolves target events', ({ onTestFinished }) => {
		const dir = mkdtempSync(path.join(tmpdir(), 'tevm-cli-parsers-'))
		onTestFinished(() => rmSync(dir, { recursive: true, force: true }))

		const callsFile = path.join(dir, 'calls.json')
		writeFileSync(callsFile, JSON.stringify([{ to: '0x1', data: '0x' }]))
		expect(loadCliJsonArray(callsFile, 'Calls')).toEqual([{ to: '0x1', data: '0x' }])
		expect(loadCliJsonArray('[{"to":"0x2"}]', 'Calls')).toEqual([{ to: '0x2' }])
		expect(() => loadCliJsonArray('{}', 'Calls')).toThrow(/JSON array/)

		const abiFile = path.join(dir, 'abi.json')
		const customEvent = {
			type: 'event',
			name: 'Deposited',
			inputs: [{ indexed: true, name: 'sender', type: 'address' }],
		}
		writeFileSync(abiFile, JSON.stringify([customEvent]))
		expect(loadCliAbi(undefined, FALLBACK_ERC20_ABI)).toBe(FALLBACK_ERC20_ABI)
		expect(loadCliAbi(abiFile)).toEqual([customEvent])
		expect(resolveCliEventAbi(undefined)).toBe(DEFAULT_TRANSFER_EVENT_ABI)
		expect(resolveCliEventAbi(abiFile, 'Deposited')).toEqual(customEvent)
		expect(() => resolveCliEventAbi(abiFile, 'Missing')).toThrow(/not found/)
	})
})
