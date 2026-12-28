import { javascript } from '@codemirror/lang-javascript'
import { Compartment, EditorState } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, keymap } from '@codemirror/view'
import { solidity } from '@replit/codemirror-lang-solidity'
import { basicSetup } from 'codemirror'
import { setupClipboard } from './clipboard'
import { type Example, examples } from './examples'
import { type RunLine, runCode } from './runner'
import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
	<header class="header">
		<div class="header-title">
			<h1>tevm playground</h1>
			<p>Run contracts on your local native ZEVM server through JSON-RPC. Start pnpm native:server in the TEVM repository first.</p>
		</div>
		<a class="header-link" href="https://tevm.sh" target="_blank" rel="noreferrer">tevm.sh →</a>
	</header>
	<div class="tabs" role="group" aria-label="Example"></div>
	<p class="blurb"></p>
	<div class="panes">
		<section class="pane">
			<div class="pane-head"><span>TypeScript — edit me</span>
				<span class="pane-actions">
					<button class="btn btn-reset" title="Restore the original example">Reset</button>
					<button class="btn btn-copy" title="Copy a complete runnable file">Copy file</button>
					<button class="btn btn-share" title="Copy a link that reproduces this exact state">Share</button>
					<button class="btn btn-run">▶ Run</button>
				</span>
			</div>
			<div class="copy-status" id="copy-status" role="status"></div>
			<div class="copy-fallback" hidden>
				<textarea class="copy-value" aria-label="Text to copy" aria-describedby="copy-status" readonly spellcheck="false" rows="5"></textarea>
				<button class="btn btn-dismiss">Dismiss</button>
			</div>
			<div class="editor ts-editor"></div>
		</section>
		<section class="pane">
			<div class="pane-head"><span class="sol-label">Solidity — precompiled with solc 0.8.28</span></div>
			<div class="editor sol-editor"></div>
		</section>
	</div>
	<section class="pane output-pane">
		<div class="pane-head"><span>Output</span><span class="run-status" role="status"></span></div>
		<pre class="output"><span class="dim">Press Run. Requests execute on your local ZEVM server at localhost:8545.</span></pre>
	</section>
	<footer class="foot">
		Solidity here is precompiled — in-browser solc is not in this version.
		Copied files run as-is in a fresh project: <code>npm install viem</code>, then <code>node --experimental-strip-types file.ts</code> (or tsx).
	</footer>
`

const tabsEl = app.querySelector<HTMLElement>('.tabs')!
const blurbEl = app.querySelector<HTMLElement>('.blurb')!
const outputEl = app.querySelector<HTMLPreElement>('.output')!
const statusEl = app.querySelector<HTMLElement>('.run-status')!
const runBtn = app.querySelector<HTMLButtonElement>('.btn-run')!
const resetBtn = app.querySelector<HTMLButtonElement>('.btn-reset')!
const clipboard = setupClipboard(app)

const dark = window.matchMedia('(prefers-color-scheme: dark)')
const themeCompartment = new Compartment()
const solThemeCompartment = new Compartment()
const themeExt = () => (dark.matches ? oneDark : [])

let current: Example = examples[0]
let selection = 0
const drafts = new Map<string, EditorState>()

const tsView = new EditorView({
	parent: app.querySelector('.ts-editor')!,
	state: EditorState.create({ doc: '', extensions: [] }),
})
const solView = new EditorView({
	parent: app.querySelector('.sol-editor')!,
	state: EditorState.create({ doc: '', extensions: [] }),
})

const tsState = (doc: string) =>
	EditorState.create({
		doc,
		extensions: [
			// basicSetup also binds Mod-Enter (insert blank line).
			keymap.of([
				{
					key: 'Mod-Enter',
					run: () => {
						void run()
						return true
					},
				},
			]),
			basicSetup,
			javascript({ typescript: true }),
			themeCompartment.of(themeExt()),
		],
	})
const solState = (doc: string) =>
	EditorState.create({
		doc,
		extensions: [basicSetup, solidity, solThemeCompartment.of(themeExt()), EditorState.readOnly.of(true)],
	})

dark.addEventListener('change', () => {
	for (const [id, state] of drafts) {
		drafts.set(id, state.update({ effects: themeCompartment.reconfigure(themeExt()) }).state)
	}
	tsView.dispatch({ effects: themeCompartment.reconfigure(themeExt()) })
	solView.dispatch({ effects: solThemeCompartment.reconfigure(themeExt()) })
})

// --- URL state: #e=<id> and, if the code was edited, &c=<base64 code> ---
const encodeState = () => {
	const code = tsView.state.doc.toString()
	const params = new URLSearchParams({ e: current.id })
	if (code !== current.code) {
		let binary = ''
		for (const byte of new TextEncoder().encode(code)) binary += String.fromCharCode(byte)
		params.set('c', btoa(binary))
	}
	return `#${params}`
}
const decodeHash = (): { example: Example; code: string } => {
	const params = new URLSearchParams(location.hash.slice(1))
	const example = examples.find((e) => e.id === params.get('e')) ?? examples[0]
	let code = example.code
	const c = params.get('c')
	if (c !== null) {
		try {
			// Legacy links used raw base64. URLSearchParams parsed any + as a space.
			const binary = atob(c.replace(/ /g, '+'))
			code = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
				Uint8Array.from(binary, (ch) => ch.charCodeAt(0)),
			)
		} catch {
			/* bad hash — fall back to the example's own code */
		}
	}
	return { example, code }
}

const renderTabs = () => {
	for (const example of examples) {
		const button = document.createElement('button')
		button.type = 'button'
		button.className = 'tab'
		button.textContent = example.title
		button.dataset.example = example.id
		button.onclick = () => {
			if (example !== current) select(example)
		}
		tabsEl.appendChild(button)
	}
}

const select = (e: Example, code?: string) => {
	clipboard.clear()
	if (selection && current !== e) drafts.set(current.id, tsView.state)
	const draft = code === undefined ? drafts.get(e.id) : undefined
	drafts.delete(e.id)
	selection++
	current = e
	tsView.setState(draft ?? tsState(code ?? e.code))
	solView.setState(solState(e.solidity))
	blurbEl.textContent = e.blurb
	outputEl.innerHTML =
		'<span class="dim">Press Run. Requests execute on your local ZEVM server at localhost:8545.</span>'
	statusEl.textContent = ''
	history.replaceState(null, '', encodeState())
	for (const button of tabsEl.querySelectorAll('button')) {
		button.setAttribute('aria-pressed', String(button.dataset.example === current.id))
	}
}

let running = false
const run = async () => {
	if (running) return
	const startedOn = selection
	running = true
	runBtn.disabled = true
	runBtn.textContent = '… running'
	statusEl.textContent = 'executing locally…'
	outputEl.innerHTML = ''
	const started = performance.now()
	const append = (line: RunLine) => {
		if (selection !== startedOn) return
		const span = document.createElement('span')
		span.className = `line ${line.kind}`
		span.textContent = `${line.text}\n`
		outputEl.appendChild(span)
		outputEl.scrollTop = outputEl.scrollHeight
	}
	try {
		await runCode(tsView.state.doc.toString(), append)
		if (selection !== startedOn) return
		statusEl.textContent = `done in ${((performance.now() - started) / 1000).toFixed(2)}s`
	} catch (err) {
		if (selection !== startedOn) return
		const text = err instanceof Error ? `${err.name}: ${err.message || err.stack || 'Unknown error'}` : String(err)
		append({ kind: 'error', text })
		statusEl.textContent = 'failed'
	} finally {
		running = false
		runBtn.disabled = false
		runBtn.textContent = '▶ Run'
	}
}

runBtn.onclick = run
resetBtn.onclick = () => {
	if (tsView.state.doc.toString() !== current.code && window.confirm('Discard edits and reset this example?')) {
		select(current, current.code)
	}
}
clipboard.copyBtn.onclick = () => clipboard.copy('file', tsView.state.doc.toString())
clipboard.shareBtn.onclick = () => {
	const url = `${location.origin}${location.pathname}${encodeState()}`
	history.replaceState(null, '', url)
	return clipboard.copy('link', url)
}

const loadHash = () => {
	const { example, code } = decodeHash()
	select(example, code)
}

renderTabs()
loadHash()
window.addEventListener('hashchange', loadHash)
