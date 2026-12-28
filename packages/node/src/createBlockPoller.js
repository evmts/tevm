/** Milliseconds between block polls while a `block` listener is subscribed. */
const BLOCK_POLL_INTERVAL = 50

/** Largest block gap replayed one block at a time. A larger gap emits only the tip block. */
const MAX_BLOCK_REPLAY = 64n

/**
 * Create the engine's `block` event poller. It polls only while a `block` listener is subscribed,
 * because native interval mining happens on a background thread. Each subscription first records
 * the current head as its baseline, so it never replays blocks mined before it. Then it emits
 * every new block in order, at most {@link MAX_BLOCK_REPLAY} per poll.
 * @param {{
 *   enqueue: (operation: () => Promise<void>) => Promise<void>
 *   execute: (request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>
 *   events: import('./ZevmEngine.js').ZevmEngine['events']
 *   isClosed: () => boolean
 *   observe: (work: () => Promise<void>) => Promise<void>
 * }} context
 * @returns {{ onChange: (event: string) => void; needsBaseline: () => boolean; poll: () => Promise<void>; stop: () => void }}
 * `needsBaseline` indicates that a new subscription still needs its first head reading.
 * `onChange` follows listener changes, `poll` emits new blocks, `stop` clears the timer.
 * @example
 * import { createBlockPoller } from './createBlockPoller.js'
 * const blocks = createBlockPoller({ enqueue, execute, events, isClosed: () => closed, observe })
 * await blocks.poll()
 */
export const createBlockPoller = ({ enqueue, execute, events, isClosed, observe }) => {
	let lastBlock = 0n
	// Counts subscriptions (first listener added). `baselined` names the subscription `lastBlock` belongs to.
	let subscription = 0
	let baselined = 0
	/** @type {ReturnType<typeof setInterval> | undefined} */
	let timer
	// True while a timer poll is queued or running, so a slow backend never accumulates polls.
	let pending = false
	const emitBlocks = async () => {
		const current = subscription
		const rawAfter = await execute({ method: 'eth_blockNumber' })
		if (typeof rawAfter !== 'string' || !/^0x[0-9a-fA-F]+$/.test(rawAfter))
			throw new Error(`backend returned an invalid eth_blockNumber quantity: ${JSON.stringify(rawAfter)}`)
		const after = BigInt(rawAfter)
		if (current !== subscription || events.listenerCount('block') === 0) return
		if (baselined !== current || after < lastBlock) {
			baselined = current
			lastBlock = after
			return
		}
		// Bound the synchronous work of one poll: after a large jump, emit only the tip block.
		if (after - lastBlock > MAX_BLOCK_REPLAY) lastBlock = after - 1n
		while (lastBlock < after) {
			if (current !== subscription || events.listenerCount('block') === 0) return
			const number = lastBlock + 1n
			const block = await execute({ method: 'eth_getBlockByNumber', params: [`0x${number.toString(16)}`, false] })
			if (current !== subscription || events.listenerCount('block') === 0) return
			// A missing block is retried by the next poll. Never advance past it.
			if (block === null) return
			// Advance one block at a time: a failed fetch is retried by the next poll instead of skipped.
			lastBlock = number
			events.emit('block', block)
		}
	}
	const needsBaseline = () => baselined !== subscription && events.listenerCount('block') > 0
	const poll = async () => {
		if (!isClosed() && events.listenerCount('block') > 0) await observe(emitBlocks)
	}
	const stop = () => {
		subscription++
		clearInterval(timer)
		timer = undefined
	}
	/** @param {string} event */
	const onChange = (event) => {
		if (event !== 'block') return
		if (events.listenerCount('block') === 0) return stop()
		if (timer || isClosed()) return
		subscription++
		// A request ahead of this task may have already recorded the baseline.
		void enqueue(async () => {
			if (needsBaseline()) await poll()
		})
		timer = setInterval(() => {
			if (pending) return
			pending = true
			void enqueue(poll).finally(() => {
				pending = false
			})
		}, BLOCK_POLL_INTERVAL)
		// Node timers keep the process alive unless unref'd. Browser timers are numbers.
		const handle = /** @type {{unref?: unknown}} */ (timer)
		if (typeof handle?.unref === 'function') handle.unref()
	}
	return { onChange, needsBaseline, poll, stop }
}
