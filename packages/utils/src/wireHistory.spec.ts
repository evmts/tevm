import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Hex } from './abitype.js'
import type { SerializeToJson } from './SerializeToJson.js'
import { hexToBigInt, toHex } from './viem.js'

interface Row<V> {
	readonly value: V
	tag?: string
}
interface Maybe<V> {
	readonly next?: V | null
}

interface Entry {
	readonly height: bigint
	readonly sizes: Set<bigint>
}

describe('historical data shapes in JSON consumers', () => {
	it('maps sets nested in interface arrays without widening their element type', () => {
		expectTypeOf<SerializeToJson<Row<Maybe<Set<bigint>>[]>>>().toEqualTypeOf<Row<Maybe<ReadonlyArray<Hex>>[]>>()
		expectTypeOf<SerializeToJson<Maybe<Row<bigint | boolean>>>>().toEqualTypeOf<Maybe<Row<Hex | boolean>>>()
		expectTypeOf<SerializeToJson<Set<bigint | boolean>>>().toEqualTypeOf<ReadonlyArray<Hex | boolean>>()
	})

	it('keeps exact quantities across a consumer JSON round trip, including repeated values in sets', () => {
		let seed = 0x2c7ea212
		const samples = [0n, 1n, 15n, 16n, 2n ** 53n - 1n, 2n ** 53n, 2n ** 53n + 1n, 2n ** 256n - 1n]
		for (let i = 0; i < 128; i++) {
			let value = 0n
			for (let j = 0; j < 8; j++) {
				seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
				value = (value << 32n) | BigInt(seed)
			}
			samples.push(value)
		}
		const entries: Entry[] = samples.map((height) => ({ height, sizes: new Set([height, 0n, height, 1n]) }))
		const output: SerializeToJson<Entry[]> = entries.map(({ height, sizes }) => ({
			height: toHex(height),
			sizes: Array.from(sizes, (size) => toHex(size)),
		}))
		const text = JSON.stringify(output)
		const expected = entries.map(({ height, sizes }) => ({
			height: `0x${height.toString(16)}`,
			sizes: [...sizes].map((v) => `0x${v.toString(16)}`),
		}))
		expect(text).toBe(JSON.stringify(expected))
		const decoded: SerializeToJson<Entry[]> = JSON.parse(text)
		expect(
			decoded.map(({ height, sizes }) => ({
				height: hexToBigInt(height),
				sizes: new Set(sizes.map((v) => hexToBigInt(v))),
			})),
		).toEqual(entries)
	})
})
