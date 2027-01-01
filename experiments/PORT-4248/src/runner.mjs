// Page-side runner. Nothing beyond this module loads until a reader shows intent to run.
export const createRunner = ({ base, env, timeoutMs = 30_000 }) => {
	let assets
	let spare

	const load = () => {
		assets ??= (async () => {
			const response = await fetch(new URL('manifest.json', base))
			if (!response.ok) throw new Error(`The EVM runtime could not be loaded (HTTP ${response.status})`)
			const { modules, wasm, worker } = await response.json()
			return { base, env, modules, worker, wasm: await WebAssembly.compileStreaming(fetch(new URL(wasm, base))) }
		})()
		// A failed download must be retryable without a page reload.
		assets.catch(() => {
			assets = undefined
		})
		return assets
	}

	const boot = async () => {
		const { worker: file, ...prepare } = await load()
		const worker = new Worker(new URL(file, base), { type: 'module' })
		await new Promise((resolve, reject) => {
			worker.onmessage = resolve
			worker.onerror = () => reject(new Error('The EVM runtime could not be loaded'))
			worker.postMessage({ type: 'prepare', ...prepare })
		}).catch((error) => {
			worker.terminate()
			throw error
		})
		return { worker, modules: prepare.modules }
	}

	/** Download and boot ahead of the click. */
	const warm = () => {
		spare ??= boot()
		spare.catch(() => {
			spare = undefined
		})
		return spare
	}

	/** Run one sample in a fresh worker. `signal` stops it, including inside an infinite loop. */
	const run = async (code, { onEvent = () => {}, signal } = {}) => {
		const started = performance.now()
		let worker
		let modules
		try {
			;({ worker, modules } = await warm())
		} catch (error) {
			return { ok: false, error: error.message, ms: performance.now() - started, checks: [], rpc: [], logs: [] }
		}
		spare = undefined
		const events = { check: [], rpc: [], log: [] }
		const outcome = await new Promise((resolve) => {
			const stop = (error) => resolve({ ok: false, error })
			const timer = setTimeout(() => stop(`Stopped after ${timeoutMs / 1000} s`), timeoutMs)
			const aborted = () => stop('Stopped')
			if (signal?.aborted) aborted()
			signal?.addEventListener('abort', aborted, { once: true })
			worker.onerror = (event) => stop(event.message || 'The sample worker failed')
			worker.onmessage = ({ data: { type, ...event } }) => {
				if (type === 'done') {
					clearTimeout(timer)
					signal?.removeEventListener('abort', aborted)
					resolve(event)
					return
				}
				events[type]?.push(event)
				onEvent(type, event)
			}
			worker.postMessage({ type: 'run', code, base, modules })
		})
		worker.terminate()
		const ms = performance.now() - started
		// Boot the next isolated worker now, so the next edit runs without a wait.
		warm().catch(() => {})
		return { ...outcome, ms, checks: events.check, rpc: events.rpc, logs: events.log }
	}
	return { warm, run }
}
