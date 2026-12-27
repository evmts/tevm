/**
 * Executes the TypeScript pane's code against the real viem modules
 * bundled into this page. Import statements are resolved against a static
 * module map (this is a playground, not a bundler), then the remaining body
 * runs as an async function with console output captured.
 */

import * as viem from 'viem'
import * as chains from 'viem/chains'

const moduleMap: Record<string, Record<string, unknown>> = {
	'viem/chains': chains as never,
	viem: viem as never,
}

export interface RunLine {
	kind: 'log' | 'error' | 'info'
	text: string
}

const stringify = (v: unknown): string => {
	if (typeof v === 'string') return v
	if (typeof v === 'bigint') return `${v}n`
	if (v instanceof Error) return v.stack ?? v.message
	try {
		return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x), 2) ?? String(v)
	} catch {
		return String(v)
	}
}

export async function runCode(code: string, onLine: (line: RunLine) => void, timeoutMs = 90_000): Promise<void> {
	const deadline = performance.now() + timeoutMs
	const checkDeadline = () => {
		if (performance.now() >= deadline)
			throw new Error(`Timed out after ${timeoutMs / 1000}s before the program started.`)
	}
	let active = true
	let timer: ReturnType<typeof setTimeout> | undefined
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			reject(
				new Error(
					`Timed out after ${timeoutMs / 1000}s. Code may still be running and sending requests. Check your local ZEVM server before retrying.`,
				),
			)
		}, timeoutMs)
	})
	try {
		// The compiler is large. Download it only when the user first presses Run.
		const { compile } = await Promise.race([import('./compile'), timeout])
		checkDeadline()
		const { js, imports } = compile(code)
		// Synchronous compilation can exhaust the deadline before the timer can fire.
		checkDeadline()
		const names: string[] = []
		const values: unknown[] = []
		for (const { module: mod, name, alias } of imports) {
			if (!Object.hasOwn(moduleMap, mod))
				throw new Error(`This playground can only import from: ${Object.keys(moduleMap).join(', ')} (got '${mod}')`)
			const source = moduleMap[mod]
			if (!Object.hasOwn(source, name)) throw new Error(`'${name}' is not exported by '${mod}'`)
			names.push(alias)
			values.push(source[name])
		}

		// Keep output local to this invocation. Timed-out work can continue in the page.
		const capture =
			(kind: RunLine['kind'], method: 'log' | 'error' | 'warn') =>
			(...args: unknown[]) => {
				console[method](...args)
				if (active) onLine({ kind, text: args.map(stringify).join(' ') })
			}
		const localConsole = Object.assign(Object.create(console), {
			log: capture('log', 'log'),
			error: capture('error', 'error'),
			warn: capture('info', 'warn'),
		})

		if (!names.includes('console')) {
			names.push('console')
			values.push(localConsole)
		}
		const fn = new Function(...names, `return (async () => {\n${js}\n})()`)
		checkDeadline()
		await Promise.race([fn(...values), timeout])
	} finally {
		active = false
		clearTimeout(timer)
	}
}
