import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

/**
 * Start a server process so that the client and the engine do not share an event loop.
 * @param {'plain' | 'flight'} kind
 */
export async function startServer(kind) {
	const child = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [kind])
	const [{ port, direct }] = await once(child, 'message')
	return {
		url: `http://127.0.0.1:${port}`,
		direct: `http://127.0.0.1:${direct}`,
		/** Change the simulated network and return the counters since the last change. */
		network: async (settings = {}) => {
			child.send(settings)
			const [{ stats }] = await once(child, 'message')
			return stats
		},
		stop: () => child.kill(),
	}
}
