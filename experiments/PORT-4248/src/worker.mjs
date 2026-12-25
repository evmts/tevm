// One worker runs one sample, once. The page terminates it afterwards, so no state is shared.
import { onCheck, sampleLine, show } from './assert.mjs'
import { linkImports } from './imports.mjs'

const send = (type, data) => postMessage({ type, ...data })
onCheck((check) => send('check', check))
for (const level of ['log', 'info', 'warn', 'error']) {
	console[level] = (...values) =>
		send('log', { level, text: values.map((v) => (typeof v === 'string' ? v : show(v))).join(' ') })
}

let fatal = false
const fail = (error) => {
	if (fatal) return
	fatal = true
	send('done', { ok: false, error: String(error?.message ?? error), name: error?.name, line: sampleLine(error?.stack) })
}
// Rejection events arrive in order, so once our own marker is reported every earlier one has been.
const marker = {}
let drained
addEventListener('unhandledrejection', (event) => {
	event.preventDefault()
	if (event.reason === marker) drained()
	else fail(event.reason)
})
const drainRejections = () =>
	new Promise((resolve) => {
		drained = resolve
		Promise.reject(marker)
	})

addEventListener('message', async ({ data }) => {
	const { base, modules, wasm, env = {} } = data
	if (data.type === 'prepare') {
		globalThis.process = { env }
		globalThis.__tevmDocs = { wasm, engines: 0, onRpc: (call) => send('rpc', call) }
		await Promise.all([modules.tevm, modules['node:assert/strict']].map((file) => import(new URL(file, base).href)))
		send('ready')
		return
	}
	try {
		const linked = linkImports(data.code, (specifier) => {
			if (!Object.hasOwn(modules, specifier)) {
				throw new Error(`"${specifier}" is not available here. Available: ${Object.keys(modules).join(', ')}`)
			}
			return new URL(modules[specifier], base).href
		})
		await import(URL.createObjectURL(new Blob([linked], { type: 'text/javascript' })))
		await drainRejections()
		if (!fatal) send('done', { ok: true })
	} catch (error) {
		fail(error)
	}
})
