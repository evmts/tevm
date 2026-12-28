const MAX_LIMIT = 32
const MIN_LIMIT = 2
const SUCCESSES_PER_STEP = 10

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Limits how many requests run at once and adapts to the endpoint. A refused request halves the limit and pauses every
 * request; successful ones raise it again step by step. Free endpoints differ widely: some accept 32 parallel requests,
 * and others refuse 8.
 *
 * @returns {{run: <T>(task: () => Promise<T>) => Promise<T>, refused: (pauseMs: number) => void, limit: () => number}} Pacer.
 *
 * @example
 * ```js
 * import { createRequestPacer } from './createRequestPacer.js'
 *
 * const pacer = createRequestPacer()
 * await pacer.run(async () => 'done')
 * ```
 */
export const createRequestPacer = () => {
	let limit = 16
	let active = 0
	let successes = 0
	let resumeAt = 0
	/** @type {Array<() => void>} */
	const waiting = []
	const wake = () => {
		while (active < limit) {
			const next = waiting.shift()
			if (!next) return
			active++
			next()
		}
	}
	return {
		limit: () => limit,
		run: async (task) => {
			await new Promise((/** @type {(value?: unknown) => void} */ resolve) => {
				waiting.push(resolve)
				wake()
			})
			try {
				// Another refusal can extend the pause while this request waits.
				for (let pause = resumeAt - Date.now(); pause > 0; pause = resumeAt - Date.now()) await sleep(pause)
				const result = await task()
				if (++successes % SUCCESSES_PER_STEP === 0 && limit < MAX_LIMIT) limit++
				return result
			} finally {
				active--
				wake()
			}
		},
		refused: (pauseMs) => {
			const now = Date.now()
			// One burst of refusals counts once.
			if (now >= resumeAt) limit = Math.max(MIN_LIMIT, limit >> 1)
			resumeAt = Math.max(resumeAt, now + pauseMs)
		},
	}
}
