import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { examples } from '../src/examples'
import { runCode } from '../src/runner'

// Inspect the generated JavaScript without ever executing editor code or contacting a node.
const body = vi.fn<(...values: unknown[]) => Promise<void>>()
function captureBody(..._parts: string[]) {
	return body
}
const create = vi.fn(captureBody)

beforeEach(() => {
	vi.clearAllMocks()
	vi.useFakeTimers()
	vi.stubGlobal('Function', create)
	body.mockResolvedValue(undefined)
})

afterEach(() => {
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	vi.useRealTimers()
})

const generated = () => create.mock.calls[0].at(-1)
test('preserves literals containing TypeScript-like syntax', async () => {
	await runCode("console.log('Hello! world', 'x as const')", vi.fn())
	expect(generated()).toContain('Hello! world')
	expect(generated()).toContain('x as const')
})

test('removes type imports and annotations while resolving named aliases', async () => {
	await runCode(
		"import type { Address } from 'viem'\nimport { type Hex, toHex as hex } from 'viem'\nconst a: Address = hex(1) as Hex",
		vi.fn(),
	)
	expect(generated()).not.toMatch(/import |Address|Hex|export /)
	expect(generated()).toContain('hex(1)')
	expect(body.mock.calls[0][create.mock.calls[0].indexOf('hex')]).toBeTypeOf('function')
})

test('handles a type-only import and leaves import-like text inside templates intact', async () => {
	await runCode("import type { Address } from 'viem'\nconst text = `\nimport { bogus } from 'text'\n`", vi.fn())
	expect(generated()).toContain("import { bogus } from 'text'")
	expect(generated()).not.toMatch(/Address|export /)
})

test.each([
	["import { unknown } from 'viem'", 'is not exported'],
	["import { toHex } from 'other'", 'can only import from'],
	["import * as viem from 'viem'", 'named imports only'],
])('rejects unsupported imports: %s', async (source, reason) => {
	await expect(runCode(source, vi.fn())).rejects.toThrow(reason)
	expect(create).not.toHaveBeenCalled()
})

test('rejects malformed input before generating a runnable function', async () => {
	await expect(runCode("console.log('a'", vi.fn())).rejects.toThrow(SyntaxError)
	expect(create).not.toHaveBeenCalled()
})

test.each(examples)('prepares $id without making an RPC call', async ({ code }) => {
	await runCode(code, vi.fn())
	expect(generated()).not.toMatch(/import |export /)
	expect(generated()).toContain('http://localhost:8545')
	expect(vi.getTimerCount()).toBe(0)
})

test('the timeout warns that pending operations may continue', async () => {
	body.mockReturnValueOnce(new Promise(() => {}))
	const output = vi.fn()
	const log = vi.spyOn(console, 'log').mockImplementation(() => {})
	const pending = expect(runCode('', output, 10)).rejects.toThrow('may still be running')
	await vi.dynamicImportSettled()
	const capture = body.mock.calls[0].at(-1) as Console
	expect(console.log).toBe(log)
	capture.log('before')
	await Promise.all([pending, vi.advanceTimersByTimeAsync(10)])
	capture.log('after')
	expect(output).toHaveBeenCalledExactlyOnceWith({ kind: 'log', text: 'before' })
})

test('keeps a named import aliased to console as the only console binding', async () => {
	await runCode("import { toHex as console } from 'viem'; console(1)", vi.fn())
	expect(create.mock.calls[0].slice(0, -1)).toEqual(['console'])
	expect(body.mock.calls[0]).toHaveLength(1)
	expect(body.mock.calls[0][0]).toBeTypeOf('function')
})

test('expires during a stalled compiler import and never starts the late program', async () => {
	const compile = vi.fn(() => ({ imports: [], js: '' }))
	let release!: () => void
	const waiting = new Promise<void>((resolve) => {
		release = resolve
	})
	vi.doMock('../src/compile', async () => {
		await waiting
		return { compile }
	})
	try {
		const done = vi.fn()
		const pending = runCode('', vi.fn(), 10).then(done, done)
		await vi.advanceTimersByTimeAsync(10)
		expect(done).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ message: expect.stringContaining('Timed out') }),
		)
		release()
		await pending
		await vi.dynamicImportSettled()
		expect(compile).not.toHaveBeenCalled()
		expect(create).not.toHaveBeenCalled()
		expect(vi.getTimerCount()).toBe(0)
	} finally {
		release()
		vi.doUnmock('../src/compile')
	}
})

test('does not start the program when compilation consumed the deadline', async () => {
	let now = 0
	vi.spyOn(performance, 'now').mockImplementation(() => now)
	vi.doMock('../src/compile', () => ({
		compile() {
			// Advancing a monotonic clock without firing the timer simulates synchronous work.
			now += 11
			return { imports: [], js: '' }
		},
	}))
	try {
		await expect(runCode('', vi.fn(), 10)).rejects.toThrow('Timed out')
		expect(create).not.toHaveBeenCalled()
		expect(vi.getTimerCount()).toBe(0)
	} finally {
		vi.doUnmock('../src/compile')
	}
})
