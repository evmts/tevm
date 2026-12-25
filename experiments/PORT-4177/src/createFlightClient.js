import { createFlightBuilder } from './createFlightBuilder.js'
import { FlightError } from './FlightError.js'
import { encodeValue, Ref } from './Ref.js'

/** @param {any} error Whether the server certainly rejected the request instead of losing it. */
const isFinal = (error) =>
	[-32700, -32600, -32601, -32602].includes(error?.code) || (error?.status >= 400 && error?.status < 500)

/** @param {unknown} value @param {Ref[]} refs */
const collectRefs = (value, refs) => {
	if (value instanceof Ref) refs.push(value)
	else if (value !== null && typeof value === 'object') for (const item of Object.values(value)) collectRefs(item, refs)
	return refs
}

/** @param {unknown} value @param {Map<Ref, unknown>} values @returns {unknown} */
const fillRefs = (value, values) => {
	if (value instanceof Ref) return values.get(value)
	if (Array.isArray(value)) return value.map((item) => fillRefs(item, values))
	if (value === null || typeof value !== 'object') return value
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillRefs(item, values)]))
}

/**
 * Run programs of dependent RPC steps in one round trip against a server using `createFlightEngine`.
 * A flight commits completely or not at all, and lost responses are retried without repeating it.
 * @param {{ request: (request: any) => Promise<any> }} client For example, `createHttpClient({ url })`.
 * @param {{ retries?: number; retryDelay?: number }} [options]
 */
export function createFlightClient(client, { retries = 5, retryDelay = 50 } = {}) {
	/** @type {Promise<{ epoch: string; issued: number }> | undefined} */
	let opened

	/** @param {unknown} request */
	const deliver = async (request) => {
		for (let attempt = 0; ; attempt++) {
			try {
				return { attempts: attempt + 1, result: await client.request(request) }
			} catch (cause) {
				if (isFinal(cause)) {
					const { code, message } = /** @type {{ code?: number; message: string }} */ (cause)
					// Only a first delivery proves that nothing ran.
					throw new FlightError(`Server rejected the flight: ${message}`, {
						code,
						cause,
						rolledBack: attempt === 0 ? true : undefined,
					})
				}
				if (attempt >= retries) throw new FlightError('No response from the server; the outcome is unknown', { cause })
				await new Promise((resolve) => setTimeout(resolve, retryDelay * 2 ** attempt))
			}
		}
	}
	const open = () => {
		opened ??= deliver({ method: 'tevm_openFlights' }).then(({ result }) => result)
		opened.catch(() => {
			opened = undefined
		})
		return opened
	}

	/**
	 * @template T
	 * @param {(flight: ReturnType<typeof createFlightBuilder>['builder']) => T} build Records the steps.
	 * @returns {Promise<any>} The callback's return value with every ref replaced by its value.
	 */
	const flight = async (build) => {
		const { steps, builder } = createFlightBuilder()
		const returned = build(builder)
		const refs = [...new Set(collectRefs(returned, []))]
		const out = refs.map(encodeValue)
		for (let expired = 0; ; expired++) {
			const horizon = await open()
			const id = crypto.randomUUID()
			const params = [{ id, epoch: horizon.epoch, since: horizon.issued, steps, out }]
			const { attempts, result } = await deliver({ method: 'tevm_runFlight', params })
			horizon.issued = Math.max(horizon.issued, result.issued)
			const { outcome } = result
			if (outcome.ok)
				return fillRefs(returned, new Map(refs.map((ref, index) => [ref, ref.decode(outcome.value[index])])))
			if (!outcome.lost)
				throw new FlightError(`Step ${outcome.step} failed: ${outcome.error.message}`, {
					...outcome.error,
					step: outcome.step,
					method: steps[outcome.step]?.method,
					rolledBack: outcome.rolledBack,
				})
			if (outcome.lost === 'restarted') opened = undefined
			// A refused first delivery never ran, so it is safe to resend it with the updated horizon.
			if (outcome.lost === 'expired' && attempts === 1 && expired < retries) continue
			throw new FlightError(`Flight outcome is unavailable: ${outcome.lost}`, {
				lost: outcome.lost,
				rolledBack: attempts === 1 ? true : undefined,
			})
		}
	}
	return { flight }
}
