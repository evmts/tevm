import { spawn } from 'node:child_process'
import { once } from 'node:events'

/** Start `upstream.mjs` in a child process. @returns {Promise<{ url: string, stop: () => void }>} */
export const startUpstream = async () => {
	const child = spawn(process.execPath, [new URL('./upstream.mjs', import.meta.url).pathname], {
		stdio: ['ignore', 'pipe', 'inherit'],
	})
	const [port] = await Promise.race([
		once(child.stdout, 'data'),
		once(child, 'exit').then(() => Promise.reject(new Error('upstream exited before listening'))),
	])
	return { url: `http://127.0.0.1:${String(port).trim()}`, stop: () => void child.kill() }
}
