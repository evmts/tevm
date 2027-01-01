import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { MessageChannel, type MessagePort, receiveMessageOnPort } from 'node:worker_threads'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// Compile the named function straight from its published example. Leave the surrounding
// app (imports, client startup and browser Worker construction) out of the test.
function loadExample<T>(page: string, file: string, name: string, globals: Record<string, unknown> = {}): T {
	const guide = readFileSync(new URL(`../src/content/docs/${page}.mdx`, import.meta.url), 'utf8')
	const blocks = guide.matchAll(/^```ts title="([^"]+)"\r?\n([\s\S]*?)^```/gm)
	const code = Array.from(blocks).find((block) => block[1] === file)?.[2]
	if (!code) throw new Error(`Missing ${file} in ${page}`)
	const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest)
	const fn = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)
	if (!fn) throw new Error(`Missing ${name} in ${file}`)
	const js = ts.transpile(fn.getText(source), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
	return runInNewContext(`${js}\n${name}`, { exports: {}, ...globals }, { filename: file }) as T
}

type Backend = { rpc(json: string): Promise<string | null>; close(): void }
type WorkerFactory = (worker: MessagePort & { terminate(): void }) => Backend
const createWorkerBackend = loadExample<WorkerFactory>(
	'start/browsers-and-wasm',
	'custom-backend.ts',
	'createWorkerBackend',
)
const pending = Symbol('pending')

function openChannel() {
	const { port1, port2 } = new MessageChannel()
	const backend = createWorkerBackend(Object.assign(port1, { terminate: () => port1.close() }))
	port1.start()
	const results: (string | null | typeof pending)[] = []

	function send(json: string): number {
		const index = results.length
		results.push(pending)
		void backend.rpc(json).then((value) => {
			results[index] = value
		})
		const envelope = receiveMessageOnPort(port2)?.message
		expect(envelope).toStrictEqual({ id: expect.any(Number), json })
		return envelope.id
	}

	async function reply(id: number, response: string | null) {
		// The backend listener runs before this barrier, including for ignored messages.
		const delivered = once(port1, 'message')
		port2.postMessage({ id, response })
		await delivered
	}

	return { backend, send, reply, results, port2 }
}

const request = '{"jsonrpc":"2.0","id":7,"method":"eth_chainId"}'
const notification = '{"jsonrpc":"2.0","method":"eth_blockNumber"}'
const batch = `[ ${notification}, ${request} ]`

// Slots 0..2 address calls in issue order. Slot 3 is an unissued transport ID.
// Distinct strings at each step make the first reply observable even on repeats.
function replies(step: number) {
	const response = JSON.stringify({ jsonrpc: '2.0', id: 7, result: `0x${step}` })
	return [0, 1, 2, 3].flatMap((slot) => [{ slot, response }, { slot, response: null }])
}

function* schedules() {
	for (const first of replies(1)) {
		for (const second of replies(2)) {
			for (const third of replies(3)) yield [first, second, third]
		}
	}
}

describe('Browsers & WebAssembly: custom worker backend', () => {
	it('routes each prefix of all 8³ reply sequences to the matching pending calls', async () => {
		const checked = new Set<string>()
		for (const schedule of schedules()) {
			const { backend, send, reply, results, port2 } = openChannel()
			try {
				const ids = [send(request), send(batch), send(notification)]
				expect(new Set(ids).size).toBe(3)
				await Promise.resolve()
				expect(results).toStrictEqual([pending, pending, pending])
				const unknown = Math.max(...ids) + 1
				for (const [step, event] of schedule.entries()) {
					await reply(ids[event.slot] ?? unknown, event.response)
					const history = schedule.slice(0, step + 1)
					const expected = ids.map((_, i) => {
						const first = history.find((entry) => entry.slot === i)
						return first ? first.response : pending
					})
					expect(results, JSON.stringify(history)).toStrictEqual(expected)
				}
				checked.add(JSON.stringify(schedule))
			} finally {
				backend.close()
				port2.close()
			}
		}
		expect(checked.size).toBe(8 ** 3)
	})

	it('ignores a late duplicate after a new call reuses the JSON-RPC id and closes the worker', async () => {
		const { backend, send, reply, results, port2 } = openChannel()
		try {
			const first = send(request)
			const answer = '{"jsonrpc":"2.0","id":7,"result":"0x7a69"}'
			await reply(first, answer)
			const second = send(batch)
			await reply(first, null)
			expect(results).toStrictEqual([answer, pending])
			await reply(second, `[${answer}]`)
			expect(results).toStrictEqual([answer, `[${answer}]`])
			const closed = once(port2, 'close')
			backend.close()
			await closed
		} finally {
			port2.close()
		}
	})
})

type TraceCall = (url: string, to: string, data?: string) => Promise<unknown>

function traceClient(response: Response) {
	const sent: Request[] = []
	const traceCall = loadExample<TraceCall>('guides/debugger-ui', 'fetch-trace.ts', 'traceCall', {
		fetch: async (url: string, init: RequestInit) => {
			sent.push(new Request(url, init))
			return response
		},
	})
	return { sent, traceCall }
}

describe('Browser trace viewer: traceCall', () => {
	const url = 'https://trace.example/rpc'
	const to = '0x0000000000000000000000000000000000000123'

	it.each([undefined, '0x0001ff'])('posts the trace options and preserves a failed trace with data %s', async (data) => {
		const result = {
			gas: 6,
			failed: true,
			truncated: false,
			returnValue: '0x',
			structLogs: [{ pc: 4, op: 'REVERT', gas: 10, gasCost: 0, depth: 1, stack: ['0x0', '0x0'], memory: [] }],
		}
		const { sent, traceCall } = traceClient(Response.json({ jsonrpc: '2.0', id: 1, result }, { status: 299 }))
		await expect(traceCall(url, to, data)).resolves.toStrictEqual(result)
		expect(sent).toHaveLength(1)
		const post = sent[0]!
		expect(post.url).toBe(url)
		expect(post.method).toBe('POST')
		expect(post.headers.get('content-type')).toBe('application/json')
		expect(await post.json()).toStrictEqual({
			jsonrpc: '2.0',
			id: 1,
			method: 'debug_traceCall',
			params: [{ to, data: data ?? '0x' }, 'latest', { enableMemory: true, enableReturnData: true }],
		})
	})

	it('reports the RPC code and message for a successful HTTP response', async () => {
		const error = { code: -32602, message: 'Invalid params' }
		const { traceCall } = traceClient(Response.json({ jsonrpc: '2.0', id: 1, error }))
		await expect(traceCall(url, to)).rejects.toThrow(/^RPC error -32602: Invalid params$/)
	})

	it('rejects HTTP 300 before trying to parse a non-JSON body', async () => {
		const { traceCall } = traceClient(new Response('Multiple Choices', { status: 300 }))
		await expect(traceCall(url, to)).rejects.toThrow(/^RPC HTTP error: 300$/)
	})
})
