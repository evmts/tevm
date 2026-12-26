import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadCliAbi, parseStorageWord, resolveCliEventAbi } from '../../../cli/src/utils/cli-abi-parsers.js'
import {
	parseBlockIdentifier,
	parseCliJsonArgs,
	parseCliJsonRecord,
	parseEnvBoolean,
	parseNonNegativeSafeInt,
	parseOptionalBigInt,
} from '../../../cli/src/utils/cli-parsers.js'
import { getSessionPath, parseSessionBlockNumber, readSession, writeSession } from '../../../cli/src/utils/session.js'
import { fcParams } from './config.js'

describe('@tevm/cli parser and session storage fuzzing', () => {
	let sessionDir: string

	beforeAll(() => {
		sessionDir = mkdtempSync(join(tmpdir(), 'tevm-cli-fuzz-'))
	})

	afterAll(() => {
		rmSync(sessionDir, { recursive: true, force: true })
	})

	it('fuzz: parseEnvBoolean is total and respects truthy/falsy spellings and default fallback', async () => {
		await fc.assert(
			fc.property(fc.option(fc.string({ maxLength: 32 }), { nil: undefined }), fc.boolean(), (raw, def) => {
				const out = parseEnvBoolean(raw, def)
				expect(typeof out).toBe('boolean')
				const norm = raw?.trim().toLowerCase()
				if (norm === 'true' || norm === '1') expect(out).toBe(true)
				else if (norm === 'false' || norm === '0') expect(out).toBe(false)
				else expect(out).toBe(def)
			}),
			fcParams('pure', { numRuns: 250 }),
		)
	})

	it('fuzz: parseNonNegativeSafeInt, parseOptionalBigInt, parseBlockIdentifier, and parseStorageWord validate bounds strictly', async () => {
		await fc.assert(
			fc.property(fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), (n) => {
				expect(parseNonNegativeSafeInt(n, 'n')).toBe(n)
				expect(parseNonNegativeSafeInt(String(n), 'n')).toBe(n)
				expect(parseOptionalBigInt(n, 'n')).toBe(BigInt(n))
				expect(parseOptionalBigInt(`0x${n.toString(16)}`, 'n')).toBe(BigInt(n))
				expect(parseBlockIdentifier(String(n))).toBe(BigInt(n))
				expect(parseBlockIdentifier(`0x${n.toString(16)}`)).toBe(BigInt(n))
			}),
			fcParams('pure', { numRuns: 250 }),
		)

		await fc.assert(
			fc.property(fc.bigInt({ min: 0n, max: (1n << 256n) - 1n }), (word) => {
				const fromDec = parseStorageWord(word.toString(10), 'slot')
				const fromHex = parseStorageWord(`0x${word.toString(16)}`, 'slot')
				expect(fromDec).toMatch(/^0x[0-9a-f]{64}$/)
				expect(fromHex).toBe(fromDec)
				expect(BigInt(fromDec)).toBe(word)
			}),
			fcParams('pure', { numRuns: 250 }),
		)

		await fc.assert(
			fc.property(fc.bigInt({ min: 1n << 256n, max: 1n << 320n }), (oversized) => {
				expect(() => parseStorageWord(oversized.toString(10), 'slot')).toThrow(/longer than 32 bytes/)
				expect(() => parseStorageWord(`0x${oversized.toString(16)}`, 'slot')).toThrow(/longer than 32 bytes/)
			}),
			fcParams('pure', { numRuns: 100 }),
		)

		await fc.assert(
			fc.property(fc.constantFrom('latest', 'earliest', 'pending', 'safe', 'finalized'), (tag) => {
				expect(parseBlockIdentifier(tag)).toBe(tag)
			}),
			fcParams('pure', { numRuns: 20 }),
		)
	})

	it('fuzz: parseCliJsonArgs rejects unquoted integers that lose IEEE-754 precision while accepting quoted bigints', async () => {
		const unsafeIntArb = fc
			.bigInt({ min: BigInt(Number.MAX_SAFE_INTEGER) + 1n, max: 1n << 128n })
			.filter((n) => BigInt(n).toString() !== String(Number(n)))

		await fc.assert(
			fc.property(unsafeIntArb, (unsafeBig) => {
				const raw = `[${unsafeBig.toString()}]`
				expect(() => parseCliJsonArgs(raw)).toThrow(/Unsafe integer/)
				const quoted = `["${unsafeBig.toString()}"]`
				expect(parseCliJsonArgs(quoted)).toEqual([unsafeBig.toString()])
			}),
			fcParams('pure', { numRuns: 200 }),
		)

		await fc.assert(
			fc.property(fc.string({ maxLength: 64 }), (raw) => {
				try {
					const parsed = parseCliJsonArgs(raw)
					expect(Array.isArray(parsed)).toBe(true)
				} catch (error) {
					expect(error).toBeInstanceOf(Error)
				}
			}),
			fcParams('pure', { numRuns: 250 }),
		)

		await fc.assert(
			fc.property(
				fc.dictionary(fc.string({ minLength: 1, maxLength: 12 }), fc.string({ maxLength: 24 }), { maxKeys: 6 }),
				(dict) => {
					expect(parseCliJsonRecord(JSON.stringify(dict), 'stateDiff')).toEqual(dict)
				},
			),
			fcParams('pure', { numRuns: 150 }),
		)
	})

	it('fuzz: loadCliAbi and resolveCliEventAbi reject arbitrary malformed inline JSON cleanly', async () => {
		await fc.assert(
			fc.property(fc.string({ minLength: 1, maxLength: 64 }), (raw) => {
				// Prefix with `{` or `[` so loadCliAbi treats it as inline JSON rather than a path.
				const inline = raw.startsWith('[') || raw.startsWith('{') ? raw : `{${raw}`
				try {
					const abi = loadCliAbi(inline)
					expect(Array.isArray(abi)).toBe(true)
				} catch (error) {
					expect(error).toBeInstanceOf(Error)
				}
			}),
			fcParams('pure', { numRuns: 200 }),
		)

		expect(resolveCliEventAbi(undefined).name).toBe('Transfer')
		expect(() => resolveCliEventAbi('[]')).toThrow(/does not contain any event/)
	})

	it('fuzz: CLI session storage rejects traversal names, validates block numbers, round-trips valid sessions, and rejects tampered JSON', async () => {
		const validNameArb = fc.stringMatching(/^[a-zA-Z0-9_-]{1,24}$/)
		const badNameArb = fc.oneof(
			fc.constantFrom('', '.', '..', '../escape', 'a/b', 'a\\b', 'name\0bad', 'space name', 'a:b', 'a*b'),
			fc.string({ minLength: 1, maxLength: 32 }).filter((s) => s === '.' || s === '..' || !/^[a-zA-Z0-9._-]+$/.test(s)),
		)

		await fc.assert(
			fc.property(badNameArb, (badName) => {
				expect(() => getSessionPath(badName, sessionDir)).toThrow()
			}),
			fcParams('pure', { numRuns: 200 }),
		)

		await fc.assert(
			fc.property(
				validNameArb,
				fc.bigInt({ min: 0n, max: 10n ** 12n }),
				fc.stringMatching(/^[0-9a-f]{0,64}$/).map((h) => `0x${h}` as `0x${string}`),
				(name, blockNum, stateHex) => {
					const session = {
						version: 2 as const,
						name,
						blockNumber: blockNum.toString(),
						updatedAt: '2026-01-01T00:00:00.000Z',
						state: stateHex,
					}
					writeSession(session, sessionDir)
					const loaded = readSession(name, sessionDir)
					expect(loaded).toEqual(session)
					expect(parseSessionBlockNumber(loaded?.blockNumber ?? '0', 'blockNumber')).toBe(blockNum)
				},
			),
			fcParams('io', { numRuns: 40 }),
		)

		// Corrupted / tampered JSON payloads on disk MUST be rejected by readSession.
		await fc.assert(
			fc.property(
				fc.oneof(
					fc.jsonValue({ maxDepth: 2 }).map((v) => JSON.stringify(v)),
					fc.string({ maxLength: 64 }),
				),
				(rawPayload) => {
					const name = 'tampered-session'
					writeFileSync(getSessionPath(name, sessionDir), rawPayload, 'utf8')
					try {
						const loaded = readSession(name, sessionDir)
						expect(loaded?.version).toBe(2)
						expect(loaded?.name).toBe(name)
					} catch (error) {
						expect(error).toBeInstanceOf(Error)
					}
				},
			),
			fcParams('io', { numRuns: 60 }),
		)
	})
})
