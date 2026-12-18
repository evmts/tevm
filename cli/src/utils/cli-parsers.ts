import { readFileSync } from 'node:fs'
import type { Abi, AbiEvent } from 'viem'

const DECIMAL_UINT_RE = /^(0|[1-9][0-9]*)$/
const HEX_UINT_RE = /^0x[0-9a-fA-F]+$/
const UNSAFE_JSON_INT_RE = /(^|[:,[\s])(-?[1-9][0-9]{15,})(?=[,\]}\s]|$)/g
const VALID_BLOCK_TAGS = new Set(['latest', 'earliest', 'pending', 'safe', 'finalized'])

/** Fallback ERC-20 ABI used when a CLI contract call omits an explicit ABI. */
export const FALLBACK_ERC20_ABI = [
	{
		inputs: [],
		name: 'totalSupply',
		outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
		stateMutability: 'view',
		type: 'function',
	},
	{
		inputs: [{ internalType: 'address', name: 'account', type: 'address' }],
		name: 'balanceOf',
		outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
		stateMutability: 'view',
		type: 'function',
	},
] as const satisfies Abi

/** Default ERC-20 Transfer event definition for event filter commands. */
export const DEFAULT_TRANSFER_EVENT_ABI: AbiEvent = {
	anonymous: false,
	inputs: [
		{ indexed: true, name: 'from', type: 'address' },
		{ indexed: true, name: 'to', type: 'address' },
		{ indexed: false, name: 'value', type: 'uint256' },
	],
	name: 'Transfer',
	type: 'event',
}

/** Parse a boolean environment variable strictly (`true`/`false`/`1`/`0`). */
export function parseEnvBoolean(raw: string | undefined, defaultValue: boolean): boolean {
	if (raw === undefined || raw === '') {
		return defaultValue
	}
	const normalized = raw.trim().toLowerCase()
	if (normalized === 'true' || normalized === '1') {
		return true
	}
	if (normalized === 'false' || normalized === '0') {
		return false
	}
	return defaultValue
}

/** Parse a non-negative safe integer from a CLI number or decimal environment string. */
export function parseNonNegativeSafeInt(value: unknown, fieldName: string): number {
	if (typeof value === 'number') {
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new Error(`Invalid ${fieldName} "${value}"; expected a non-negative safe integer`)
		}
		return value
	}
	if (typeof value === 'string') {
		const trimmed = value.trim()
		if (!DECIMAL_UINT_RE.test(trimmed)) {
			throw new Error(`Invalid ${fieldName} "${value}"; expected a non-negative decimal integer`)
		}
		const parsed = Number(trimmed)
		if (!Number.isSafeInteger(parsed)) {
			throw new Error(`Invalid ${fieldName} "${value}"; exceeds Number.MAX_SAFE_INTEGER`)
		}
		return parsed
	}
	throw new Error(`Invalid ${fieldName}; expected a non-negative safe integer`)
}

/** Parse an optional non-negative BigInt quantity from decimal or 0x-prefixed hex. */
export function parseOptionalBigInt(value: unknown, fieldName: string): bigint | undefined {
	if (value === undefined || value === null || value === '') {
		return undefined
	}
	if (typeof value === 'bigint') {
		if (value < 0n) {
			throw new Error(`Invalid ${fieldName} "${value}"; expected a non-negative integer`)
		}
		return value
	}
	if (typeof value === 'number') {
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new Error(`Invalid ${fieldName} "${value}"; expected a non-negative safe integer`)
		}
		return BigInt(value)
	}
	if (typeof value === 'string') {
		const trimmed = value.trim()
		if (!DECIMAL_UINT_RE.test(trimmed) && !HEX_UINT_RE.test(trimmed)) {
			throw new Error(`Invalid ${fieldName} "${value}"; expected a non-negative decimal or 0x-hex integer`)
		}
		return BigInt(trimmed)
	}
	throw new Error(`Invalid ${fieldName}; expected a non-negative integer`)
}

/** Parse a block tag (`latest`, `earliest`, `pending`, `safe`, `finalized`) or block number. */
export function parseBlockIdentifier(
	value: unknown,
): 'latest' | 'earliest' | 'pending' | 'safe' | 'finalized' | bigint | undefined {
	if (value === undefined || value === null || value === '') {
		return undefined
	}
	if (typeof value === 'bigint') {
		if (value < 0n) {
			throw new Error(`Invalid block identifier "${value}"`)
		}
		return value
	}
	if (typeof value !== 'string') {
		throw new Error(`Invalid block identifier "${String(value)}"`)
	}
	const trimmed = value.trim()
	if (VALID_BLOCK_TAGS.has(trimmed)) {
		return trimmed as 'latest' | 'earliest' | 'pending' | 'safe' | 'finalized'
	}
	if (DECIMAL_UINT_RE.test(trimmed) || HEX_UINT_RE.test(trimmed)) {
		return BigInt(trimmed)
	}
	throw new Error(`Invalid block identifier "${value}"`)
}

/** Detect unquoted integers above `Number.MAX_SAFE_INTEGER` in raw JSON outside string literals. */
function assertNoUnsafeJsonIntegers(source: string, fieldName: string): void {
	let inString = false
	let escaped = false
	let stripped = ''
	for (let i = 0; i < source.length; i++) {
		const ch = source[i] ?? ''
		if (inString) {
			if (escaped) {
				escaped = false
			} else if (ch === '\\') {
				escaped = true
			} else if (ch === '"') {
				inString = false
			}
			stripped += ' '
		} else if (ch === '"') {
			inString = true
			stripped += ' '
		} else {
			stripped += ch
		}
	}
	for (const match of stripped.matchAll(UNSAFE_JSON_INT_RE)) {
		const rawNum = match[2]
		if (rawNum && BigInt(rawNum).toString() !== String(Number(rawNum))) {
			throw new Error(
				`Unsafe integer ${rawNum} in ${fieldName} loses precision in JSON; quote large integers as strings (e.g. "${rawNum}")`,
			)
		}
	}
}

/** Parse a CLI JSON array argument (supporting empty string as `[]` and rejecting unsafe unquoted integers). */
export function parseCliJsonArgs(value: unknown, fieldName = 'args'): unknown[] {
	if (value === undefined || value === null) {
		return []
	}
	if (Array.isArray(value)) {
		return value
	}
	if (typeof value !== 'string') {
		throw new Error(`${fieldName} must be a JSON array`)
	}
	const trimmed = value.trim()
	if (trimmed.length === 0) {
		return []
	}
	assertNoUnsafeJsonIntegers(trimmed, fieldName)
	let parsed: unknown
	try {
		parsed = JSON.parse(trimmed)
	} catch (error) {
		throw new Error(`Invalid ${fieldName} JSON: ${error instanceof Error ? error.message : String(error)}`)
	}
	if (!Array.isArray(parsed)) {
		throw new Error(`${fieldName} must be a JSON array`)
	}
	return parsed
}

/** Parse a CLI JSON object mapping string keys to string values (e.g. `--state-diff`). */
export function parseCliJsonRecord(value: unknown, fieldName: string): Record<string, string> | undefined {
	if (value === undefined || value === null || value === '') {
		return undefined
	}
	let parsed: unknown = value
	if (typeof value === 'string') {
		try {
			parsed = JSON.parse(value)
		} catch (error) {
			throw new Error(`Invalid ${fieldName} JSON: ${error instanceof Error ? error.message : String(error)}`)
		}
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new Error(`${fieldName} must be a JSON object`)
	}
	const record: Record<string, string> = {}
	for (const [key, entry] of Object.entries(parsed)) {
		if (typeof entry !== 'string') {
			throw new Error(`${fieldName}.${key} must be a string`)
		}
		record[key] = entry
	}
	return record
}

/** Load a JSON array from inline JSON or a file path. */
export function loadCliJsonArray(value: unknown, fieldName: string): Record<string, unknown>[] {
	if (Array.isArray(value)) {
		return value as Record<string, unknown>[]
	}
	if (typeof value !== 'string' || value.trim().length === 0) {
		return []
	}
	const trimmed = value.trim()
	let parsed: unknown
	try {
		const source = trimmed.startsWith('[') || trimmed.startsWith('{') ? trimmed : readFileSync(trimmed, 'utf8')
		parsed = JSON.parse(source)
	} catch (error) {
		if (error instanceof SyntaxError) {
			throw new Error(`${fieldName} must be inline JSON or a readable JSON file`)
		}
		throw error
	}
	if (!Array.isArray(parsed)) {
		throw new Error(`${fieldName} must be a JSON array`)
	}
	return parsed as Record<string, unknown>[]
}

/** Parse a 32-byte storage slot/value word from `0x`-prefixed hex or strict non-negative decimal. */
export function parseStorageWord(value: string, fieldName: string): `0x${string}` {
	const trimmed = value.trim()
	let hex: string
	if (trimmed.startsWith('0x') || trimmed.startsWith('0X')) {
		hex = trimmed.slice(2)
		if (hex.length === 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
			throw new Error(`${fieldName} must be 0x-prefixed hexadecimal or a non-negative decimal integer: ${value}`)
		}
	} else if (DECIMAL_UINT_RE.test(trimmed)) {
		hex = BigInt(trimmed).toString(16)
	} else {
		throw new Error(`${fieldName} must be 0x-prefixed hexadecimal or a non-negative decimal integer: ${value}`)
	}
	if (hex.length > 64) {
		throw new Error(`${fieldName} is longer than 32 bytes: ${value}`)
	}
	return `0x${hex.toLowerCase().padStart(64, '0')}`
}

/** Parse an inline JSON ABI or ABI file path, optionally returning a fallback ABI when omitted. */
export function loadCliAbi(abiOption: unknown, fallback?: Abi): Abi {
	if (abiOption === undefined || abiOption === null || abiOption === '') {
		if (fallback) {
			return fallback
		}
		throw new Error('ABI is required')
	}
	if (Array.isArray(abiOption)) {
		return abiOption as Abi
	}
	if (typeof abiOption !== 'string') {
		throw new Error('Invalid ABI: expected a JSON string or file path')
	}
	const trimmed = abiOption.trim()
	try {
		const source = trimmed.startsWith('[') || trimmed.startsWith('{') ? trimmed : readFileSync(trimmed, 'utf8')
		const parsed: unknown = JSON.parse(source)
		if (Array.isArray(parsed)) {
			return parsed as Abi
		}
		if (typeof parsed === 'object' && parsed !== null && 'type' in parsed && parsed.type === 'event') {
			return [parsed as AbiEvent]
		}
		throw new Error('ABI must be a JSON array')
	} catch (error) {
		throw new Error(`Invalid ABI JSON: ${error instanceof Error ? error.message : String(error)}`)
	}
}

/** Resolve a single AbiEvent from a CLI ABI option and optional event name. */
export function resolveCliEventAbi(abiOption: unknown, eventName?: string): AbiEvent {
	if (!abiOption) {
		return DEFAULT_TRANSFER_EVENT_ABI
	}
	const abi = loadCliAbi(abiOption)
	const events = abi.filter((item): item is AbiEvent => item.type === 'event')
	if (events.length === 0) {
		throw new Error('Provided ABI does not contain any event definitions')
	}
	if (eventName) {
		const matched = events.find((item) => item.name === eventName)
		if (!matched) {
			throw new Error(`Event "${eventName}" was not found in the provided ABI`)
		}
		return matched
	}
	return events[0] as AbiEvent
}
