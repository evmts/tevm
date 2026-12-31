/**
 * Makes `[data-tevm-cell]` blocks runnable. Host-agnostic: the static build in
 * this experiment and the existing Vocs output use the same file.
 * Nothing heavy is fetched until a reader points at, focuses or runs a cell.
 */
const base = new URL('.', import.meta.url)
const TIMEOUT_MS = Number(document.documentElement.dataset.tevmTimeout) || 10_000
const TYPING_PAUSE_MS = 120

const element = (tag, properties = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), properties)
	node.append(...children)
	return node
}

let modulePromise
const compileEngine = () => {
	modulePromise ??= WebAssembly.compileStreaming(fetch(new URL('zevm.wasm', base))).catch((error) => {
		modulePromise = undefined
		throw error
	})
	return modulePromise
}

const bootWorker = async () => {
	const worker = new Worker(new URL('worker.js', base), { type: 'module' })
	const ready = new Promise((resolve, reject) => {
		worker.onmessage = () => resolve(worker)
		worker.onerror = (event) => reject(new Error(event.message || 'The runtime could not be loaded.'))
	})
	worker.postMessage({ type: 'boot', module: await compileEngine() })
	return ready
}

/** One booted worker is always waiting, so a run starts without start-up cost. */
let spare
const warm = () => {
	spare ??= bootWorker().catch((error) => {
		spare = undefined
		throw error
	})
	spare.catch(() => {})
	return spare
}
const takeWorker = () => {
	const worker = warm()
	spare = undefined
	return worker
}

/** Start a run. `cancel` works at any point, including inside a synchronous infinite loop. */
const start = (code, traceAt) => {
	let worker
	let timer
	let settle
	let finished = false
	const finish = (outcome) => {
		if (finished) return
		finished = true
		clearTimeout(timer)
		if (!outcome.trace) worker?.terminate()
		settle(outcome)
	}
	const done = new Promise((resolve) => {
		settle = resolve
	})
	takeWorker().then(
		(booted) => {
			worker = booted
			if (finished) return worker.terminate()
			warm()
			timer = setTimeout(() => finish({ stopped: `Stopped after ${TIMEOUT_MS / 1000} seconds.` }), TIMEOUT_MS)
			worker.onerror = (event) => finish({ stopped: event.message || 'The sample crashed.' })
			worker.onmessage = ({ data }) => finish({ run: data.run, trace: data.trace, worker })
			worker.postMessage({ type: 'run', code, traceAt })
		},
		(error) => finish({ stopped: `The EVM could not be loaded: ${error.message}` }),
	)
	return { done, cancel: () => finish({ cancelled: true }) }
}

const renderRun = (run, stepInto) => {
	const list = element('ol', { className: 'cell-checks' })
	for (const check of run.checks) {
		const detail = check.operator === 'ok' ? check.actual : `${check.actual} ${check.ok ? '=' : '≠'} ${check.expected}`
		const text = check.operator === 'equal' || check.operator === 'ok' ? detail : `${check.operator}: ${detail}`
		list.append(
			element(
				'li',
				{ className: check.ok ? 'pass' : 'fail' },
				element('span', { className: 'mark', textContent: check.ok ? 'Pass' : 'Fail' }),
				element('span', { className: 'line', textContent: check.line ? `line ${check.line}` : '' }),
				element('code', { textContent: text }),
			),
		)
	}
	const output = element('pre', { className: 'cell-logs', textContent: run.logs.map(({ text }) => text).join('\n') })
	const rows = run.rpc.map(({ method, params, result, failed, execution, ms }) => {
		const action = element('td')
		if (execution !== undefined) {
			const button = element('button', { type: 'button', textContent: 'Step through' })
			button.setAttribute('aria-label', `Step through ${method} ${execution + 1}`)
			button.onclick = () => stepInto(execution)
			action.append(button)
		}
		return element(
			'tr',
			{ className: failed ? 'fail' : '' },
			element('td', {}, element('code', { textContent: method })),
			action,
			element('td', {}, element('code', { textContent: params, title: params })),
			element('td', {}, element('code', { textContent: result, title: result })),
			element('td', { textContent: `${ms.toFixed(2)} ms` }),
		)
	})
	const head = element('tr', {}, ...['Request', '', 'Params', 'Result', 'Time'].map((text) => element('th', { textContent: text })))
	const ledger = element(
		'details',
		{ open: run.rpc.some(({ execution }) => execution !== undefined) },
		element('summary', { textContent: `${run.rpc.length} engine requests` }),
		element('div', { className: 'scroll' }, element('table', {}, element('thead', {}, head), element('tbody', {}, ...rows))),
	)
	return [list, ...(run.logs.length ? [output] : []), ...(run.rpc.length ? [ledger] : [])]
}

const statusText = ({ run, stopped }) => {
	if (stopped) return stopped
	const count = `${run.checks.filter(({ ok }) => ok).length} of ${run.checks.length} checks passed`
	if (run.ok) return `${count} in ${run.ms.toFixed(0)} ms`
	const { name, message, line } = run.error
	return `${line ? `Line ${line}: ` : ''}${name}: ${message}`
}

const createStepper = (panel, returnFocus) => {
	let worker
	const close = () => {
		worker?.terminate()
		worker = undefined
		panel.replaceChildren()
		panel.hidden = true
	}
	const open = (outcome) => {
		close()
		panel.hidden = false
		const { trace } = outcome
		if (!trace || trace.error || trace.steps === 0) {
			outcome.worker?.terminate()
			panel.append(element('p', { textContent: trace?.error ?? 'No bytecode ran in this request.' }))
			return
		}
		worker = outcome.worker
		const slider = element('input', { type: 'range', min: 0, max: trace.steps - 1, value: 0, step: 1 })
		slider.setAttribute('aria-label', 'Execution step')
		const position = element('output')
		const view = element('div', { className: 'step-view' })
		let waiting = false
		let wanted
		// Only the newest position is requested, so a fast drag never queues stale frames.
		const request = (step) => {
			if (waiting) {
				wanted = step
				return
			}
			waiting = true
			worker?.postMessage({ type: 'seek', step })
		}
		worker.onmessage = ({ data: { frame } }) => {
			waiting = false
			const current = frame.rows.find(({ step }) => step === frame.step)
			position.textContent = `Step ${frame.step + 1} of ${trace.steps}${trace.truncated ? ' (truncated)' : ''}, ${current.op}, ${current.gas} gas left`
			slider.setAttribute('aria-valuetext', position.textContent)
			const ops = frame.rows.map(({ step, pc, op, gasCost, depth }) =>
				element('li', {
					className: step === frame.step ? 'current' : '',
					textContent: `${String(pc).padStart(5)}  ${'  '.repeat(depth - 1)}${op}  −${gasCost}`,
				}),
			)
			const words = (title, values) =>
				element(
					'section',
					{},
					element('h4', { textContent: title }),
					element('pre', { textContent: values.length ? values.join('\n') : 'empty' }),
				)
			view.replaceChildren(
				element('ol', { className: 'ops' }, ...ops),
				words('Stack, top first', frame.stack),
				words('Memory', frame.memory.map((word, index) => `${(index * 32).toString(16).padStart(4, '0')}  ${word}`)),
				words('Storage', frame.storage.map(([slot, value]) => `${slot} → ${value}`)),
			)
			panel.dispatchEvent(new CustomEvent('frame', { detail: frame.step }))
			if (wanted !== undefined) {
				const next = wanted
				wanted = undefined
				request(next)
			}
		}
		slider.oninput = () => request(Number(slider.value))
		const dismiss = element('button', { type: 'button', textContent: 'Close' })
		dismiss.onclick = () => {
			close()
			returnFocus()
		}
		panel.append(element('div', { className: 'step-bar' }, slider, position, dismiss), view)
		request(0)
		slider.focus()
	}
	return { open, close }
}

const enhance = (cell) => {
	const listing = cell.querySelector('pre')
	const original = listing.textContent.replace(/\n$/, '')
	const results = cell.querySelector('.cell-results') ?? element('div', { className: 'cell-results' })
	const status = element('p', { className: 'cell-status' })
	status.setAttribute('role', 'status')
	const panel = element('div', { className: 'cell-stepper', hidden: true })
	const stepper = createStepper(panel, () => runButton.focus())
	const editor = element('textarea', { value: original, spellcheck: false, hidden: true, rows: original.split('\n').length })
	editor.setAttribute('aria-label', 'Sample code. Results update as you type.')
	editor.setAttribute('autocapitalize', 'off')

	let active
	const run = async (traceAt = -1) => {
		active?.cancel()
		stepper.close()
		cell.dataset.state = 'running'
		status.textContent = 'Running…'
		const mine = start(editor.value, traceAt)
		active = mine
		stop.hidden = false
		const outcome = await mine.done
		if (outcome.cancelled || active !== mine) return
		active = undefined
		stop.hidden = true
		status.textContent = statusText(outcome)
		cell.dataset.state = outcome.run?.ok ? 'passed' : 'failed'
		results.replaceChildren(...(outcome.run ? renderRun(outcome.run, run) : []))
		if (traceAt >= 0 && outcome.run) stepper.open(outcome)
		cell.dispatchEvent(new CustomEvent('tevm-run', { bubbles: true, detail: outcome.run }))
	}

	const runButton = element('button', { type: 'button', className: 'primary', textContent: 'Run', onclick: () => run() })
	const editButton = element('button', { type: 'button', textContent: 'Edit' })
	const reset = element('button', { type: 'button', textContent: 'Reset', hidden: true })
	const stop = element('button', { type: 'button', textContent: 'Stop', hidden: true })
	stop.onclick = () => {
		active?.cancel()
		active = undefined
		stop.hidden = true
		cell.dataset.state = 'failed'
		status.textContent = 'Stopped.'
	}
	const setEditing = (editing) => {
		editor.hidden = !editing
		listing.hidden = editing
		editButton.hidden = editing
		reset.hidden = !editing
	}
	editButton.onclick = () => {
		setEditing(true)
		editor.focus()
	}
	reset.onclick = () => {
		editor.value = original
		setEditing(false)
		run()
	}
	let pause
	editor.oninput = () => {
		editor.rows = editor.value.split('\n').length
		clearTimeout(pause)
		pause = setTimeout(run, TYPING_PAUSE_MS)
	}
	editor.onkeydown = (event) => {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault()
			clearTimeout(pause)
			run()
		}
	}
	const prepare = () => warm()
	cell.addEventListener('pointerenter', prepare, { once: true })
	cell.addEventListener('focusin', prepare, { once: true })
	const bar = element('div', { className: 'cell-bar' }, runButton, stop, editButton, reset, status)
	listing.after(editor, bar)
	bar.after(results, panel)
	cell.dataset.live = ''
}

const enhanceAll = () => {
	for (const cell of document.querySelectorAll('[data-tevm-cell]:not([data-live])')) enhance(cell)
}
enhanceAll()
// A client-side router can swap the page under us.
new MutationObserver(enhanceAll).observe(document.body, { childList: true, subtree: true })
