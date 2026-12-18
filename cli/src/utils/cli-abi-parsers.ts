import { readFileSync } from 'node:fs'
import type { Abi, AbiEvent } from 'viem'

const DECIMAL_UINT_RE = /^(0|[1-9][0-9]*)$/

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
