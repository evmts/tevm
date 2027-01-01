import { createHash, randomUUID } from 'node:crypto'

/**
 * Remember flight outcomes in bounded memory without ever running one flight twice.
 *
 * Outcomes are evicted oldest first. A flight carries `since`, the number of flights the server had
 * admitted before the client created it. If an evicted outcome is newer than `since`, an unknown ID
 * may belong to a flight that already ran, so it is refused instead of executed.
 * @param {{ maxEntries: number; maxBytes: number }} limits
 */
export function createFlightJournal({ maxEntries, maxBytes }) {
	const epoch = randomUUID()
	/** @type {Map<string, { digest: string; index: number; bytes: number; settled: boolean; outcome: Promise<string> }>} */
	const entries = new Map()
	let issued = 0
	let evictedThrough = 0
	let bytes = 0

	const evict = () => {
		for (const [id, entry] of entries) {
			if (entries.size <= maxEntries && bytes <= maxBytes) return
			// The newest outcome is always kept, even when it alone exceeds the byte budget.
			if (!entry.settled || entry.index === issued) continue
			entries.delete(id)
			bytes -= entry.bytes
			evictedThrough = Math.max(evictedThrough, entry.index)
		}
	}

	return {
		/** @returns {{ epoch: string; issued: number }} */
		horizon: () => ({ epoch, issued }),
		/**
		 * Run a flight once, or return the outcome of its earlier delivery.
		 * @param {{ id: string; epoch: string; since: number }} flight
		 * @param {() => Promise<string>} run Must not reject.
		 * @returns {Promise<string>} The serialized outcome.
		 */
		once: (flight, run) => {
			const refuse = (/** @type {string} */ lost) => Promise.resolve(JSON.stringify({ ok: false, lost }))
			if (flight.epoch !== epoch) return refuse('restarted')
			const digest = createHash('sha256').update(JSON.stringify(flight)).digest('hex')
			const known = entries.get(flight.id)
			if (known) return known.digest === digest ? known.outcome : refuse('conflict')
			if (evictedThrough > flight.since) return refuse('expired')
			const outcome = run()
			const entry = { digest, index: ++issued, bytes: 0, settled: false, outcome }
			entries.set(flight.id, entry)
			return outcome.then((text) => {
				entry.settled = true
				entry.bytes = Buffer.byteLength(text)
				bytes += entry.bytes
				evict()
				return text
			})
		},
	}
}
