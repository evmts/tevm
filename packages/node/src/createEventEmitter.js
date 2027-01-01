/**
 * @typedef {{listener: (...args: unknown[]) => unknown; once: boolean; fired: boolean}} ListenerEntry
 */

/**
 * Invoke one listener entry and route synchronous throws or returned thenable rejections to `report`.
 * @param {ListenerEntry} entry
 * @param {string} event
 * @param {unknown[]} args
 * @param {(error: unknown, event: string) => void} report
 * @param {(event: string, args: unknown[]) => unknown[]} [copyArgs]
 */
const invokeListener = (entry, event, args, report, copyArgs) => {
	try {
		const returned = entry.listener(...(copyArgs ? copyArgs(event, args) : args))
		if (returned !== null && (typeof returned === 'object' || typeof returned === 'function')) {
			const then = /** @type {{then?: unknown}} */ (returned).then
			if (typeof then === 'function')
				then.call(returned, undefined, (/** @type {unknown} */ error) => report(error, event))
		}
	} catch (error) {
		report(error, event)
	}
}

/**
 * Create a zero-dependency event emitter that runs unchanged in Node, browsers and WASM hosts.
 * A throwing listener never stops later listeners and never throws out of `emit`: its error
 * goes to `onListenerError`. A listener that returns a promise or thenable is observed too:
 * its rejection goes to `onListenerError` and never becomes an unhandled rejection.
 * `onChange` runs after a listener is added or removed.
 * @template {{ [event: string]: unknown[] }} [Events=Record<string, unknown[]>]
 * @param {{
 *   onChange?: (event: string) => void
 *   onListenerError?: (error: unknown, event: string) => void
 *   copyArgs?: (event: string, args: unknown[]) => unknown[]
 * }} [hooks] Optional copyArgs isolates listeners when more than one receives the same emission.
 * @returns {import('./EngineEventEmitter.js').EngineEventEmitter<Events>}
 * @example
 * import { createEventEmitter } from './createEventEmitter.js'
 * const events = createEventEmitter()
 * events.once('block', (block) => console.log(block))
 * events.emit('block', { number: '0x1' })
 */
export function createEventEmitter({ onChange, onListenerError, copyArgs } = {}) {
	/** @type {Map<string, Array<ListenerEntry>>} */
	const registry = new Map()
	/** @param {string} event @param {(...args: unknown[]) => unknown} listener @param {boolean} once */
	const add = (event, listener, once) => {
		if (typeof listener !== 'function') throw new TypeError('listener must be a function')
		registry.set(event, [...(registry.get(event) ?? []), { listener, once, fired: false }])
		onChange?.(event)
		return emitter
	}
	/** @param {string} event @param {ListenerEntry | undefined} entry */
	const remove = (event, entry) => {
		const entries = registry.get(event)
		if (!entries || !entry || !entries.includes(entry)) return emitter
		if (entries.length === 1) registry.delete(event)
		else
			registry.set(
				event,
				entries.filter((other) => other !== entry),
			)
		onChange?.(event)
		return emitter
	}
	/** Remove the most recent registration, as Node does. @param {string} event @param {(...args: unknown[]) => unknown} listener */
	const off = (event, listener) => {
		const entries = registry.get(event)
		if (!entries) return emitter
		for (let index = entries.length - 1; index >= 0; index--) {
			const entry = /** @type {ListenerEntry} */ (entries[index])
			if (entry.listener === listener) return remove(event, entry)
		}
		return emitter
	}
	/** @param {unknown} error @param {string} event */
	const report = (error, event) => {
		try {
			onListenerError?.(error, event)
		} catch {
			// An error reporter must not break delivery to the remaining listeners.
		}
	}
	const emitter = {
		/** @param {string} event @param {(...args: unknown[]) => unknown} listener */
		on: (event, listener) => add(event, listener, false),
		/** @param {string} event @param {(...args: unknown[]) => unknown} listener */
		once: (event, listener) => add(event, listener, true),
		off,
		removeListener: off,
		/** @param {string} [event] */
		removeAllListeners: (event) => {
			const names = event === undefined ? [...registry.keys()] : registry.has(event) ? [event] : []
			for (const name of names) {
				registry.delete(name)
				onChange?.(name)
			}
			return emitter
		},
		/** @param {string} event @param {unknown[]} args */
		emit: (event, ...args) => {
			const entries = registry.get(event)
			if (!entries || entries.length === 0) return false
			for (const entry of entries) {
				if (entry.once) {
					if (entry.fired) continue
					entry.fired = true
					remove(event, entry)
				}
				// The last listener can take the original arguments. Single listeners need no extra copy.
				invokeListener(entry, event, args, report, entry === entries[entries.length - 1] ? undefined : copyArgs)
			}
			return true
		},
		/** @param {string} event */
		listenerCount: (event) => registry.get(event)?.length ?? 0,
	}
	return /** @type {import('./EngineEventEmitter.js').EngineEventEmitter<Events>} */ (/** @type {unknown} */ (emitter))
}
