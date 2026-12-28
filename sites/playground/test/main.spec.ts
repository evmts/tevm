import type { EditorState } from '@codemirror/state'
import { type EditorView, keymap } from '@codemirror/view'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { examples } from '../src/examples'
import { runCode } from '../src/runner'

vi.mock('../src/runner', () => ({ runCode: vi.fn() }))

// Keep CodeMirror's real state and bindings. Replace just the browser rendering boundary.
const editors: { state: EditorState }[] = []
vi.mock('@codemirror/view', async (importOriginal) => ({
	...(await importOriginal<typeof import('@codemirror/view')>()),
	EditorView: class {
		constructor() {
			editors.push(this)
		}
		state!: EditorState
		setState(state: EditorState) {
			this.state = state
		}
	},
}))

const button = () => ({
	textContent: '',
	onclick: async () => {},
	dataset: {},
	focus: vi.fn(),
	setAttribute: vi.fn(),
})

const address = new URL('https://playground.example/')
const tabs: ReturnType<typeof button>[] = []
const share = button()
const copyFile = button()
const reset = button()
const dismiss = button()
const fallback = { hidden: true }
const manual = { value: '', focus: vi.fn(), select: vi.fn() }
const copyStatus = { textContent: '' }
const run = button()
const status = { textContent: '' }
const output = { appendChild: vi.fn() }
const copy = vi.fn()
let events: EventTarget

beforeEach(async () => {
	vi.resetModules()
	vi.clearAllMocks()
	events = new EventTarget()
	address.hash = ''
	share.textContent = 'Share'
	copyFile.textContent = 'Copy file'
	editors.length = tabs.length = 0
	const elements = new Map<string, unknown>([
		['.tabs', { appendChild: (b: ReturnType<typeof button>) => tabs.push(b), querySelectorAll: () => tabs }],
		['.btn-share', share],
		['.btn-copy', copyFile],
		['.btn-reset', reset],
		['.btn-dismiss', dismiss],
		['.copy-fallback', fallback],
		['.copy-value', manual],
		['.copy-status', copyStatus],
		['.btn-run', run],
		['.run-status', status],
		['.output', output],
	])
	const app = { querySelector: (selector: string) => elements.get(selector) ?? {} }
	vi.stubGlobal('document', { querySelector: () => app, createElement: button })
	vi.stubGlobal('window', Object.assign(events, { matchMedia: () => new EventTarget(), confirm: vi.fn(() => true) }))
	vi.stubGlobal('navigator', { clipboard: { writeText: copy } })
	vi.stubGlobal('location', address)
	vi.stubGlobal('history', {
		replaceState: (_data: unknown, _title: string, url: string) => {
			address.href = new URL(url, address).href
		},
	})
	await import('../src/main')
	vi.useFakeTimers()
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

function navigate(hash: string) {
	address.hash = hash
	events.dispatchEvent(new Event('hashchange'))
}

test.each(['', '#e=trace&c=YT0%2BMQ%3D%3D'])('tabs preserve editor state and undo history for %s', async (hash) => {
	if (hash) navigate(hash)
	const index = hash ? 2 : 0
	const editor = editors[0]
	const original = editor.state.doc.toString()
	const edited = editor.state.update({ changes: { from: 0, insert: '// edit\n' }, selection: { anchor: 3 } }).state
	editor.state = edited
	await tabs[1].onclick()
	const second = editor.state.update({ changes: { from: 0, insert: '// second\n' } }).state
	editor.state = second
	await tabs[index].onclick()
	expect(editor.state).toBe(edited)
	expect(editor.state.doc.toString()).toBe(`// edit\n${original}`)
	expect(address.hash).toContain('&c=')
	vi.mocked(window.confirm).mockReturnValueOnce(false)
	await reset.onclick()
	expect(editor.state).toBe(edited)
	await reset.onclick()
	expect(editor.state.doc.toString()).toBe(examples[index].code)
	expect(address.hash).toBe(`#e=${examples[index].id}`)
	await tabs[1].onclick()
	expect(editor.state).toBe(second)
	await tabs[index].onclick()
	expect(editor.state.doc.toString()).toBe(examples[index].code)
})

test('explicit navigation replaces a saved draft even for an empty shared file', async () => {
	const editor = editors[0]
	editor.state = editor.state.update({ changes: { from: 0, insert: '// draft\n' } }).state
	await tabs[1].onclick()
	navigate(`#e=${examples[0].id}&c=`)
	expect(editor.state.doc.toString()).toBe('')
	await tabs[1].onclick()
	await tabs[0].onclick()
	expect(editor.state.doc.toString()).toBe('')
})

test.each(['denied', 'missing'])('offers the complete file and link when clipboard access is %s', async (why) => {
	if (why === 'missing') vi.stubGlobal('navigator', {})
	else copy.mockRejectedValueOnce(new Error('denied')).mockRejectedValueOnce(new Error('denied'))
	const editor = editors[0]
	editor.state = editor.state.update({ changes: { from: 0, insert: '// edited 🌍\n' } }).state
	await copyFile.onclick()
	expect(copyFile.textContent).toBe('Copy file')
	expect(fallback.hidden).toBe(false)
	expect(copyStatus.textContent).toContain('file')
	expect(manual.value).toBe(editor.state.doc.toString())
	expect(manual.focus).toHaveBeenCalledOnce()
	expect(manual.select).toHaveBeenCalledOnce()
	await dismiss.onclick()
	expect(fallback.hidden).toBe(true)
	expect(copyFile.focus).toHaveBeenCalledOnce()
	await share.onclick()
	expect(share.textContent).toBe('Share')
	expect(copyStatus.textContent).toContain('link')
	expect(fallback.hidden).toBe(false)
	expect(manual.value).toBe(address.href)
	expect(address.hash).toContain('&c=')
	expect(manual.select).toHaveBeenCalledTimes(2)
	vi.stubGlobal('navigator', { clipboard: { writeText: copy } })
	await share.onclick()
	expect(fallback.hidden).toBe(true)
	expect(share.textContent).toBe('Link copied ✓')
})

test('a late clipboard denial cannot reveal a previous example', async () => {
	let deny!: () => void
	copy.mockReturnValueOnce(
		new Promise((_, reject) => {
			deny = () => reject(new Error('denied'))
		}),
	)
	const pending = copyFile.onclick()
	await tabs[1].onclick()
	deny()
	await pending
	expect(fallback.hidden).toBe(true)
	expect(copyStatus.textContent).toBe('')
})

test.each(['a=>1', '', 'const s = "héllo 🌍"', '\uFEFF// source'])('share and reopen an edit: %s', async (text) => {
	const editor = editors[0]
	editor.state = editor.state.update({ changes: { from: 0, to: editor.state.doc.length, insert: text } }).state
	await share.onclick()
	const hash = new URL(copy.mock.calls[0][0]).hash
	expect(hash).not.toContain('+')
	await tabs[1].onclick()
	navigate(hash)
	expect(editor.state.doc.toString()).toBe(text)
	expect(runCode).not.toHaveBeenCalled()
})

test('legacy links with raw plus signs, malformed edits and stock examples', () => {
	navigate('#e=trace&c=YT0+MQ==')
	expect(editors[0].state.doc.toString()).toBe('a=>1')
	navigate('#e=trace&c=***')
	expect(editors[0].state.doc.toString()).toBe(examples[2].code)
	expect(address.hash).toBe('#e=trace')
})

test('Mod-Enter runs without inserting a blank line', () => {
	const state = editors[0].state
	const binding = state
		.facet(keymap)
		.flat()
		.find((b) => b.key === 'Mod-Enter')
	expect(binding?.run?.({ state, dispatch: vi.fn() } as unknown as EditorView)).toBe(true)
	expect(runCode).toHaveBeenCalledOnce()
})

test.each(['success', 'failure'])('ignores late %s even after switching back', async (result) => {
	let finish!: () => void
	const task = new Promise<void>((resolve, reject) => {
		finish = result === 'success' ? resolve : () => reject(new Error('stale failure'))
	})
	vi.mocked(runCode).mockReturnValueOnce(task)
	const pending = run.onclick()
	await tabs[1].onclick()
	await tabs[0].onclick()
	vi.mocked(runCode).mock.calls[0][1]({ kind: 'log', text: 'late output' })
	await run.onclick()
	expect(runCode).toHaveBeenCalledOnce()
	finish()
	await pending
	expect(output.appendChild).not.toHaveBeenCalled()
	expect(status.textContent).toBe('')
})

test('a second click resets the feedback timer and preserves the original label', async () => {
	await share.onclick()
	await copyFile.onclick()
	vi.advanceTimersByTime(1000)
	await share.onclick()
	vi.advanceTimersByTime(1499)
	expect(copyFile.textContent).toBe('Copy file')
	expect(share.textContent).toBe('Link copied ✓')
	vi.advanceTimersByTime(1)
	expect(share.textContent).toBe('Share')
})
