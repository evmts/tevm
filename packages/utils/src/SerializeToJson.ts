// Canonical shared type for @tevm/utils; keep until @tevm/actions removes its copy.
import type { Hex } from './abitype.js'

/**
 * A type that represents a JSON-serializable value.
 */
export type JsonSerializable =
	| bigint
	| string
	| number
	| boolean
	| null
	| JsonSerializableArray
	| JsonSerializableObject
	| JsonSerializableSet

/**
 * A type that represents a JSON-serializable array.
 */
export type JsonSerializableArray = ReadonlyArray<JsonSerializable>
/**
 * A type that represents a JSON-serializable object.
 */
export type JsonSerializableObject = { [key: string]: JsonSerializable }
/**
 * A type that represents a JSON-serializable set.
 */
export type JsonSerializableSet<T extends bigint | string | number | boolean = bigint | string | number | boolean> =
	Set<T>

/**
 * A helper type that converts a bigint to a hex string.
 */
export type BigIntToHex<T> = T extends bigint ? Hex : T
/**
 * A helper type that converts a set to a hex string.
 */
export type SetToHex<T> = T extends Set<unknown> ? Hex : T

// Inspect each declared key before indexing. A string index signature of
// unknown would otherwise swallow callable members in T[keyof T].
type Callable = (...args: never[]) => unknown
type MethodKeys<T> = keyof {
	[K in keyof T as Extract<T[K], Callable> extends never ? never : K]: never
}

/**
 * Converts data records (including interfaces) and arrays recursively.
 * Bigints become hex strings and sets of supported primitives become readonly arrays.
 * Data interfaces need no string index signature. Property modifiers are preserved.
 * Functions and instances with methods, such as Date, keep their original type.
 *
 * @example
 * ```ts
 * import type { SerializeToJson } from '@tevm/utils'
 *
 * interface Receipt {
 *   readonly gasUsed: bigint
 * }
 * const receipt: SerializeToJson<Receipt> = { gasUsed: '0x5208' }
 * ```
 */
export type SerializeToJson<T> =
	T extends JsonSerializableSet<infer S>
		? ReadonlyArray<SerializeToJson<S>>
		: T extends JsonSerializableArray
			? SerializeToJson<T[number]>[]
			: T extends ReadonlyArray<unknown>
				? { [P in keyof T]: SerializeToJson<T[P]> }
				: T extends object
					? Extract<T, Callable> | MethodKeys<T> extends never
						? { [P in keyof T]: SerializeToJson<T[P]> }
						: SetToHex<T>
					: BigIntToHex<T>
