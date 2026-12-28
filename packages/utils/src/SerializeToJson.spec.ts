import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Hex } from './abitype.js'
import type { SerializeToJson } from './SerializeToJson.js'
import { toHex } from './viem.js'

interface Receipt {
	readonly gasUsed: bigint
	status?: string
}

type WireReceipt = { readonly gasUsed: Hex; status?: string }

describe('SerializeToJson', () => {
	it('describes the wire value produced by encoding a receipt', () => {
		const receipt: Receipt = { gasUsed: 21_000n }
		const wire: SerializeToJson<Receipt> = { gasUsed: toHex(receipt.gasUsed) }
		expect(JSON.stringify(wire)).toBe('{"gasUsed":"0x5208"}')
	})
	it('maps data interfaces and aliases while preserving property modifiers', () => {
		expectTypeOf<SerializeToJson<Receipt>>().toEqualTypeOf<WireReceipt>()
		expectTypeOf<SerializeToJson<{ readonly gasUsed: bigint; status?: string }>>().toEqualTypeOf<WireReceipt>()
	})
	it('converts nested records, arrays and sets of primitive values', () => {
		interface Batch {
			receipt: Receipt | null
			items: Receipt[]
			limits: Set<bigint>
		}
		expectTypeOf<SerializeToJson<Batch>>().toEqualTypeOf<{
			receipt: WireReceipt | null
			items: WireReceipt[]
			limits: readonly Hex[]
		}>()
		expectTypeOf<SerializeToJson<Receipt[]>>().toEqualTypeOf<WireReceipt[]>()
		expectTypeOf<SerializeToJson<readonly [Receipt, Date]>>().toEqualTypeOf<readonly [WireReceipt, Date]>()
		expectTypeOf<SerializeToJson<bigint[]>>().toEqualTypeOf<Hex[]>()
		expectTypeOf<SerializeToJson<Set<bigint>>>().toEqualTypeOf<readonly Hex[]>()
	})
	it('preserves callables and instances with methods', () => {
		expectTypeOf<SerializeToJson<Date>>().toEqualTypeOf<Date>()
		expectTypeOf<SerializeToJson<Uint8Array>>().toEqualTypeOf<Uint8Array>()
		expectTypeOf<SerializeToJson<() => bigint>>().toEqualTypeOf<() => bigint>()
		interface WithMethod {
			value: bigint
			format(value: bigint): string
		}
		expectTypeOf<SerializeToJson<WithMethod>>().toEqualTypeOf<WithMethod>()
		interface IndexedWithMethod extends WithMethod {
			[key: string]: unknown
		}
		expectTypeOf<SerializeToJson<IndexedWithMethod>>().toEqualTypeOf<IndexedWithMethod>()
		interface IndexedReceipt {
			[key: string]: unknown
			value: bigint
		}
		expectTypeOf<SerializeToJson<IndexedReceipt>['value']>().toEqualTypeOf<Hex>()
		expectTypeOf<SerializeToJson<Set<Date>>>().toEqualTypeOf<Hex>()
	})
})
