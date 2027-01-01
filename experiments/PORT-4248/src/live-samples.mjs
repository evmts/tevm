// Turn the TypeScript fences of a rendered documentation page into runnable, editable samples.
// The original <pre> stays in place, so the page reads the same without JavaScript or WebAssembly.
import { createRunner } from './runner.mjs'

const el = (tag, props = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), props)
	node.append(...children)
	return node
}

const isRunnable = (code) =>
	/^\s*import\b[\s\S]*?from\s+['"]tevm(?:\/[\w-]+)?['"]/m.test(code) && /\bawait\b/.test(code)

const describe = (result) => {
	if (!result.ok) return `Failed${result.line ? ` at line ${result.line}` : ''}: ${result.error}`
	const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
	return `Passed: ${count(result.checks.length, 'check')}, ${count(result.rpc.length, 'EVM call')}, ${Math.round(result.ms)} ms`
}

const evidence = (result, code) => {
	const lines = code.split('\n')
	const checks = result.checks.map((check) => {
		const source = lines[check.line - 1]?.trim() ?? check.operator
		return el(
			'li',
			{},
			el('code', { textContent: source }),
			` ${check.ok ? 'observed' : 'failed with'} `,
			el('code', { textContent: check.actual }),
		)
	})
	const calls = result.rpc.map((call) =>
		el(
			'li',
			{},
			el('code', { textContent: call.method }),
			` ${call.ms.toFixed(2)} ms${call.error ? `: ${call.error}` : ''}`,
		),
	)
	const section = (title, items, open) =>
		items.length
			? [el('details', { open }, el('summary', { textContent: `${title} (${items.length})` }), el('ol', {}, ...items))]
			: []
	const logs = result.logs.map((log) => el('li', { textContent: log.text }))
	return [...section('Checks', checks, true), ...section('Console', logs, true), ...section('EVM calls', calls, false)]
}

const enhance = (pre, index, runner) => {
	const original = pre.textContent.replace(/\n$/, '')
	const name = `Sample ${index + 1}`
	const status = el('p', { className: 'tevm-live__status' })
	status.setAttribute('role', 'status')
	const output = el('div', { className: 'tevm-live__output' })
	const run = el('button', { type: 'button', textContent: 'Run' })
	const edit = el('button', { type: 'button', textContent: 'Edit' })
	run.setAttribute('aria-label', `Run ${name}`)
	edit.setAttribute('aria-label', `Edit ${name}`)
	const editor = el('textarea', {
		value: original,
		spellcheck: false,
		hidden: true,
		rows: original.split('\n').length + 1,
	})
	editor.setAttribute('aria-label', `${name} source`)
	let active

	const execute = async () => {
		if (active) {
			active.abort()
			return
		}
		active = new AbortController()
		run.textContent = 'Stop'
		status.textContent = 'Running…'
		const code = editor.hidden ? original : editor.value
		const result = await runner.run(code, { signal: active.signal })
		active = undefined
		run.textContent = 'Run'
		root.dataset.result = result.ok ? 'passed' : 'failed'
		status.textContent = describe(result)
		output.replaceChildren(...evidence(result, code))
	}
	run.onclick = execute
	for (const intent of ['pointerenter', 'focus']) run.addEventListener(intent, () => runner.warm().catch(() => {}))
	edit.onclick = () => {
		editor.hidden = !editor.hidden
		if (editor.hidden) editor.value = original
		edit.textContent = editor.hidden ? 'Edit' : 'Reset'
		if (!editor.hidden) editor.focus()
	}
	editor.onkeydown = (event) => {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault()
			execute()
		}
	}
	const root = el(
		'div',
		{ className: 'tevm-live' },
		el('div', { className: 'tevm-live__bar' }, run, edit, status),
		editor,
		output,
	)
	pre.after(root)
	return root
}

// React attaches its fiber to each element as it hydrates, children first. Once an element and all its
// ancestors below <html> carry one, React has finished comparing that subtree with the server's HTML,
// and adding a sibling can no longer cause a hydration mismatch.
const isHydrated = (node) => {
	for (let at = node; at !== document.documentElement; at = at.parentElement) {
		if (!Object.keys(at).some((key) => key.startsWith('__reactFiber$'))) return false
	}
	return true
}

/** Enhance every runnable sample below `scope`, including pages reached by client-side navigation. Pass `react` when React hydrates `scope`. */
export const mountLiveSamples = ({ scope = document.body, base, env, timeoutMs, react = false } = {}) => {
	if (typeof WebAssembly !== 'object' || typeof Worker !== 'function') return () => {}
	const runner = createRunner({ base: new URL(base ?? '.', document.baseURI).href, env, timeoutMs })
	const mounted = new Map()
	let poll
	const scan = () => {
		for (const [pre, root] of mounted) {
			if (pre.isConnected && root.isConnected) continue
			root.remove()
			mounted.delete(pre)
		}
		let waiting = false
		for (const pre of scope.querySelectorAll('pre')) {
			if (mounted.has(pre) || !isRunnable(pre.textContent)) continue
			if (react && !isHydrated(pre)) waiting = true
			else mounted.set(pre, enhance(pre, mounted.size, runner))
		}
		clearTimeout(poll)
		// Hydration changes no DOM, so the observer below cannot announce it.
		if (waiting) poll = setTimeout(scan, 100)
	}
	let queued = false
	const observer = new MutationObserver(() => {
		if (queued) return
		queued = true
		requestAnimationFrame(() => {
			queued = false
			scan()
		})
	})
	observer.observe(scope, { childList: true, subtree: true })
	scan()
	return () => {
		observer.disconnect()
		clearTimeout(poll)
		for (const root of mounted.values()) root.remove()
		mounted.clear()
	}
}
