import { formatAbi } from '@tevm/utils'

/**
 * Creates the event action creators from the given parameters.
 * Groups overloaded events by name, uses a null-prototype map to prevent `__proto__` mutation,
 * omits undefined optional properties, and prevents caller params from clobbering `eventName` or `abi`.
 *
 * @param {object} params - The parameters for creating event action creators.
 * @param {import('@tevm/utils').Abi} params.events - The ABI of the contract events.
 * @param {import('@tevm/utils').Hex} [params.bytecode] - The bytecode of the contract (optional).
 * @param {import('@tevm/utils').Hex} [params.deployedBytecode] - The deployed bytecode of the contract (optional).
 * @param {import('@tevm/utils').Address} [params.address] - The address of the deployed contract (optional).
 * @returns {Record<string, unknown>} An object containing event action creators for each event in the ABI.
 *
 * @example
 * ```javascript
 * import { eventsFactory } from './eventFactory.js'
 *
 * const events = eventsFactory({ events: abi })
 * ```
 */
export const eventsFactory = ({ events, bytecode, deployedBytecode, address }) => {
	/** @type {Map<string, Array<import('@tevm/utils').AbiEvent>>} */
	const byName = new Map()
	for (const item of events) {
		if (item.type !== 'event') continue
		const ev = /** @type {import('@tevm/utils').AbiEvent} */ (item)
		const existing = byName.get(ev.name)
		if (existing) existing.push(ev)
		else byName.set(ev.name, [ev])
	}
	const optionalMeta = {
		...(bytecode !== undefined ? { bytecode } : {}),
		...(deployedBytecode !== undefined ? { deployedBytecode } : {}),
		...(address !== undefined ? { address } : {}),
	}
	/** @type {Record<string, unknown>} */
	const result = Object.create(null)
	for (const [eventName, overloads] of byName) {
		const eventAbi = /** @type {import('@tevm/utils').Abi} */ (Object.freeze([...overloads]))
		const humanReadableAbi = formatAbi(overloads)
		/**
		 * Creates an event filter for a specific event.
		 * @param {object} [params] - Filter parameters (`fromBlock`, `toBlock`, `args`, `strict`).
		 * @returns {object} Event filter payload with contract ABI metadata.
		 */
		const creator = (params) => ({
			...params,
			...optionalMeta,
			eventName,
			abi: eventAbi,
			humanReadableAbi,
		})
		creator.abi = eventAbi
		creator.eventName = eventName
		creator.humanReadableAbi = humanReadableAbi
		Object.assign(creator, optionalMeta)
		result[eventName] = creator
	}
	return result
}
