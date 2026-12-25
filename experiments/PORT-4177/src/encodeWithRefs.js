import { bytesToHex } from 'viem'
import { Ref } from './Ref.js'

/**
 * Swap refs inside ABI arguments for random marker words that viem can encode.
 * @param {unknown} value
 * @param {{ type: string; components?: readonly any[] } | undefined} parameter
 * @param {Map<string, Ref>} markers
 * @returns {unknown}
 */
const mark = (value, parameter, markers) => {
	const type = parameter?.type ?? ''
	if (value instanceof Ref) {
		if (!['address', 'uint256', 'bytes32'].includes(type))
			throw new TypeError(`A ref cannot supply an ABI ${type || 'unknown'} argument; use address, uint256 or bytes32`)
		const digits = bytesToHex(crypto.getRandomValues(new Uint8Array(type === 'address' ? 20 : 32))).slice(2)
		markers.set(digits.padStart(64, '0'), value)
		return type === 'uint256' ? BigInt(`0x${digits}`) : `0x${digits}`
	}
	const array = /^(.*)\[\d*\]$/.exec(type)
	if (array && Array.isArray(value))
		return value.map((item) => mark(item, { ...parameter, type: /** @type {string} */ (array[1]) }, markers))
	if (type === 'tuple' && value !== null && typeof value === 'object') {
		const components = parameter?.components ?? []
		if (Array.isArray(value)) return value.map((item, index) => mark(item, components[index], markers))
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [
				key,
				mark(
					item,
					components.find(({ name }) => name === key),
					markers,
				),
			]),
		)
	}
	return value
}

/**
 * ABI-encode arguments that may contain refs. The result is plain hex when there are none.
 * @param {readonly unknown[]} args
 * @param {readonly { type: string; components?: readonly any[] }[]} inputs
 * @param {(args: any) => `0x${string}`} encode
 * @returns {`0x${string}` | Ref}
 */
export function encodeWithRefs(args, inputs, encode) {
	/** @type {Map<string, Ref>} */
	const markers = new Map()
	const data = encode(args.map((arg, index) => mark(arg, inputs[index], markers)))
	if (markers.size === 0) return data
	const found = [...markers].map(([digits, ref]) => {
		const start = data.indexOf(digits)
		if (start < 0 || data.indexOf(digits, start + 1) >= 0) throw new Error('Could not place a ref in the ABI data')
		return { start, ref }
	})
	/** @type {unknown[]} */
	const parts = []
	let position = 2
	for (const { start, ref } of found.sort((a, b) => a.start - b.start)) {
		if (start > position) parts.push(`0x${data.slice(position, start)}`)
		parts.push(new Ref(['word', ref]))
		position = start + 64
	}
	if (position < data.length) parts.push(`0x${data.slice(position)}`)
	return new Ref(['cat', ...parts])
}
