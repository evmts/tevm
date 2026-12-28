import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { coerceAbiValue } from './coerceAbiValue.js'
import { compileSolidity } from './compileSolidity.js'
import { createImportResolver } from './createImportResolver.js'
import { diffAccountState } from './diffAccountState.js'
import { createSessionManager, executeTool, toolSchemas } from './index.js'
import { loadProjectRemappings } from './loadProjectRemappings.js'
import { mineCall } from './mineCall.js'
import { netAssetChanges } from './netAssetChanges.js'
import { resolveFunction } from './resolveFunction.js'
import { rpc } from './rpc.js'
import { traceFallback } from './traceFallback.js'
import { withSnapshot } from './withSnapshot.js'

type Client = Parameters<typeof mineCall>[0]
type Request = { method: string; params?: unknown[] }

const SESSION = '11111111-1111-4111-8111-111111111111'
const ALICE = '0x00000000000000000000000000000000000a11ce' as const
const A = '0x00000000000000000000000000000000000000aa'
const B = '0x00000000000000000000000000000000000000bb'
const C = '0x00000000000000000000000000000000000000dd'
const word = (value: bigint) => `0x${value.toString(16).padStart(64, '0')}`
/** Runtime `PUSH0 PUSH0 REVERT`. */
const REVERTS = '0x5f5ffd' as const
/** Runtime that emits an empty LOG0. */
const LOGS = '0x5f5fa000' as const
const LOGGER = '0x00000000000000000000000000000000000000cc'
/** Runtime that calls `LOGGER` and reverts when the call fails, so a gas estimate covers the log. */
const CALLS_LOGGER = `0x5f5f5f5f5f73${LOGGER.slice(2)}5af16022575f5ffd5b00` as const
/** Initcode that stores 7 in slot 0 and returns the one-byte runtime `STOP`. It emits no log that names the contract. */
const INITCODE = '0x60075f5560015ff3' as const

describe('diffAccountState', () => {
	it('reports accounts that execution created', () => {
		const created = { balance: '0x0', nonce: 1, code: '0x00' }
		expect(diffAccountState({}, { [A]: created })).toEqual({ pre: {}, post: { [A]: created } })
	})

	it('compares quantities, code and storage by value, not by spelling', () => {
		const before = { balance: '0x0a', nonce: 1, code: '0xAB', storage: { '0x1': `0x${'AB'.repeat(32)}` } }
		const after = { balance: '0xa', nonce: 1n, code: '0xab', storage: { '0x1': `0x${'ab'.repeat(32)}` } }
		expect(diffAccountState({ [A]: before }, { [A]: after })).toEqual({ pre: {}, post: {} })
	})

	it('reads an absent slot as zero on both sides', () => {
		const at = (storage: Record<string, string>) => ({ [A]: { balance: '0x1', nonce: 0, storage } })
		for (const zero of ['0x0', '0x00', word(0n)]) expect(diffAccountState(at({}), at({ '0x1': zero })).post).toEqual({})
		expect(diffAccountState(at({ '0x1': '0x05' }), at({ '0x1': word(5n) })).post).toEqual({})
		expect(diffAccountState(at({ '0x1': word(5n) }), at({})).post).toEqual({ [A]: { storage: { '0x1': word(0n) } } })
	})
})

describe('netAssetChanges', () => {
	it('orders by code unit so the result does not depend on the host locale', () => {
		const deltas = netAssetChanges([
			{ token: 'a', from: A, to: B, amount: 1n },
			{ token: 'B', from: A, to: B, amount: 1n },
		])
		expect(deltas.map(({ token, holder }) => `${token}:${holder}`)).toEqual([`B:${A}`, `B:${B}`, `a:${A}`, `a:${B}`])
	})
})

describe('input limits', () => {
	let root = ''
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), 'tevm-mcp-limits-')))
	})
	afterAll(() => rmSync(root, { recursive: true, force: true }))

	it('names the problem when an ABI parameter has no type', () => {
		for (const parameter of [undefined, {}, { type: 7 }])
			expect(() => coerceAbiValue('1', parameter as never)).toThrow('ABI parameter is missing a valid type')
	})

	it('accepts tuple signatures and rejects text glued to the parameter list', () => {
		const parse = (signature: string) =>
			toolSchemas['evm_call_contract']?.safeParse({ session: SESSION, address: A, signature }).success
		for (const signature of [
			'balanceOf(address) view returns (uint256)',
			'function  f()',
			'swap((address,uint256))',
			'swap((address,uint256),uint256)',
			'swap((address to,uint256 amount)[] orders) payable',
			'nested(((uint8,bool)[2],bytes)) returns ((uint8,bool))',
		])
			expect(parse(signature), signature).toBe(true)
		for (const signature of ['f(uint256)b', 'f(uint256)b()', 'f(()', 'f(uint256', 'f', '(uint256)'])
			expect(parse(signature), signature).toBe(false)
	})

	it('reports the argument error of the only overload with that many arguments', () => {
		const inputs = (count: number) => Array.from({ length: count }, () => ({ type: 'uint256' }))
		const abi = [1, 2].map((count) => ({ type: 'function', name: 'f', inputs: inputs(count), outputs: [] }))
		expect(() => resolveFunction(abi as never, undefined, 'f', ['many'])).toThrow('Invalid uint256 integer')
	})

	it('rejects an oversized quantity by length', () => {
		const result = toolSchemas['evm_fork_chain']?.safeParse({ url: 'https://rpc.example', blockNumber: '9'.repeat(79) })
		expect(result?.error?.issues.map((issue) => issue.code)).toContain('too_big')
	})

	it('rejects fork credentials and unsafe block numbers in the tool schema', () => {
		const parse = (input: object) => toolSchemas['evm_fork_chain']?.safeParse(input).success
		const url = 'https://rpc.example'
		for (const bad of ['https://user@rpc.example', 'https://user:secret@rpc.example', 'ftp://rpc.example'])
			expect(parse({ url: bad }), bad).toBe(false)
		expect(parse({ url, blockNumber: String(Number.MAX_SAFE_INTEGER) })).toBe(true)
		expect(parse({ url, blockNumber: String(BigInt(Number.MAX_SAFE_INTEGER) + 1n) })).toBe(false)
	})

	it('bounds the number and total size of Solidity sources before compiling', () => {
		const files = Object.fromEntries(Array.from({ length: 257 }, (_, index) => [`F${index}.sol`, '']))
		expect(() => compileSolidity({ sources: files })).toThrow('Too many Solidity source files (max 256)')
		const half = ' '.repeat(1024 * 1024)
		expect(() => compileSolidity({ sources: { 'A.sol': half, 'B.sol': `${half} ` } })).toThrow(
			'Total Solidity source exceeds 2097152 bytes',
		)
	})

	it('bounds imported files and Foundry configuration', () => {
		writeFileSync(join(root, 'Limit.sol'), ' '.repeat(1024 * 1024))
		writeFileSync(join(root, 'Over.sol'), ' '.repeat(1024 * 1024 + 1))
		const resolveImport = createImportResolver(root)
		expect(resolveImport('Limit.sol')).toHaveProperty('contents')
		expect(resolveImport('Over.sol')).toEqual({ error: 'Import "Over.sol" exceeds maximum size of 1048576 bytes' })
		writeFileSync(join(root, 'remappings.txt'), '#'.repeat(256 * 1024))
		expect(loadProjectRemappings(root)).toEqual([])
		writeFileSync(join(root, 'remappings.txt'), '#'.repeat(256 * 1024 + 1))
		expect(() => loadProjectRemappings(root)).toThrow('remappings.txt exceeds maximum size of 262144 bytes')
	})

	it('names the libraries a contract still needs', () => {
		const source =
			'library Math { function one() public pure returns (uint) { return 1; } } contract Uses { function f() public pure returns (uint) { return Math.one(); } }'
		expect(() => compileSolidity({ source, contractName: 'Uses' })).toThrow(
			'Contract "Uses" requires external library linking: Contract.sol:Math',
		)
	})
})

describe('native engine sessions', () => {
	const sessions = createSessionManager()
	let session = ''
	let client: Client
	/** The session client with some RPC methods answered by the test. `seen` records every request. */
	const intercept = (answers: Record<string, (params?: unknown[]) => unknown>, seen: Request[] = []) =>
		({
			transport: {
				tevm: {
					request: async (request: Request) => {
						seen.push(request)
						const answer = answers[request.method]
						return answer ? answer(request.params) : rpc(client, request.method, request.params as never)
					},
				},
			},
		}) as never as Client
	const missing = () => {
		throw Object.assign(new Error('Method not found'), { code: -32601 })
	}

	beforeAll(async () => {
		session = (await sessions.createLocal()).handle
		client = sessions.get(session)
		await client.tevmSetAccount({ address: A, deployedBytecode: REVERTS })
	})
	afterAll(() => sessions.closeAll())

	it('caps the gas of a call that cannot be estimated at the EIP-7825 limit', async () => {
		for (const [gasLimit, expected] of [
			['0x3938700', '0x1000000'],
			['0x1000001', '0x1000000'],
			['0xffffff', '0xffffff'],
		] as const) {
			const seen: Request[] = []
			const capped = intercept(
				{
					eth_getBlockByNumber: async (params) => ({
						...((await rpc(client, 'eth_getBlockByNumber', params as never)) as object),
						gasLimit,
					}),
				},
				seen,
			)
			const { receipt } = await withSnapshot(client, () => mineCall(capped, { from: ALICE, to: A, data: '0x' }))
			expect(receipt.status).toBe('0x0')
			const sent = seen.find(({ method }) => method === 'eth_sendTransaction')?.params?.[0]
			expect(sent).toMatchObject({ gas: expected })
		}
	})

	it('reads a prestate without mining, and reports a revert', async () => {
		for (const [to, failed] of [
			[A, true],
			[B, false],
		] as const) {
			const seen: Request[] = []
			const traced = await traceFallback(
				intercept({}, seen),
				{ from: ALICE, to, data: '0x' },
				{ tracer: 'prestateTracer', diffMode: false, params: { from: ALICE, to, data: '0x' } },
			)
			expect(traced).toMatchObject({ failed, returnData: '0x', result: { [ALICE]: { nonce: 0 }, [to]: { nonce: 0 } } })
			expect(seen.map(({ method }) => method)).not.toContain('evm_mine')
		}
	})

	it('includes a logging account in a diff when the node has no access lists', async () => {
		await client.tevmSetAccount({ address: LOGGER, deployedBytecode: LOGS })
		await client.tevmSetAccount({ address: C, deployedBytecode: CALLS_LOGGER })
		const traced = await traceFallback(
			intercept({ eth_createAccessList: missing }),
			{ from: ALICE, to: C, data: '0x' },
			{ tracer: 'prestateTracer', diffMode: true, params: { from: ALICE, to: C, data: '0x' } },
		)
		expect(traced.failed).toBe(false)
		expect(traced.result).toHaveProperty(['post', LOGGER, 'code'], LOGS)
	})

	it('includes a created account in a diff when the node has no access lists', async () => {
		const traced = await traceFallback(
			intercept({ eth_createAccessList: missing }),
			{ from: ALICE, data: INITCODE },
			{ tracer: 'prestateTracer', diffMode: true, params: { from: ALICE, data: INITCODE } },
		)
		expect(traced.failed).toBe(false)
		const { post } = traced.result as { post: Record<string, { code?: string; nonce?: number }> }
		expect(Object.entries(post).filter(([address]) => address !== ALICE)).toEqual([
			[expect.stringMatching(/^0x[0-9a-f]{40}$/), { balance: '0x0', nonce: 1, code: '0x00' }],
		])
	})

	it('ignores malformed access-list entries', async () => {
		const accessList = [null, {}, { address: B }, { address: A, storageKeys: ['0x0'] }]
		const traced = await traceFallback(
			intercept({ eth_createAccessList: () => ({ accessList }) }),
			{ from: ALICE, data: '0x' },
			{ tracer: 'prestateTracer', diffMode: false, params: { from: ALICE, data: '0x' } },
		)
		expect(Object.keys(traced.result as object).sort()).toEqual([A, B, ALICE].sort())
	})

	it('queues an account write behind the work that holds the session', async () => {
		const balance = async () => BigInt((await rpc(client, 'eth_getBalance', [B, 'latest'])) as string)
		const release = Promise.withResolvers<void>()
		const holder = sessions.withSession(session, async () => {
			await release.promise
			return balance()
		})
		const write = executeTool('evm_set_account', { session, address: B, balance: '9' }, sessions)
		try {
			// Give an unqueued write enough round trips to land.
			for (let i = 0; i < 20; i++) await balance()
		} finally {
			release.resolve()
		}
		expect(await holder).toBe(0n)
		await write
		expect(await balance()).toBe(9n)
	})

	it('finishes the work of every session before closing its engine', async () => {
		const own = createSessionManager()
		const { handle } = await own.createLocal()
		const close = vi.spyOn(own.get(handle), 'tevmClose')
		const release = Promise.withResolvers<void>()
		const work = own.withSession(handle, async (engine) => {
			await release.promise
			return engine.getChainId()
		})
		const closed = own.closeAll()
		try {
			expect(() => own.get(handle)).toThrow('Unknown or expired session handle')
			await new Promise((resolve) => setTimeout(resolve, 20))
			expect(close).not.toHaveBeenCalled()
		} finally {
			release.resolve()
		}
		await expect(work).resolves.toBe(31337)
		await closed
		expect(close).toHaveBeenCalledOnce()
	})
})

// Windows terminates a process on these signals without running its handlers.
describe.skipIf(process.platform === 'win32')('tevm-mcp process', () => {
	it.each(['SIGTERM', 'SIGINT'] as const)('handles %s and exits 0 while a session is open', async (signal) => {
		const child = spawn(process.execPath, [fileURLToPath(new URL('./cli.js', import.meta.url))], {
			stdio: ['pipe', 'pipe', 'inherit'],
		})
		onTestFinished(() => void child.kill('SIGKILL'))
		const exited = new Promise((resolve) => child.once('exit', (code, by) => resolve({ code, by })))
		const replies = new Promise<string>((resolve, reject) => {
			let text = ''
			child.once('error', reject)
			child.once('exit', (code) => reject(new Error(`tevm-mcp exited with ${code} before it replied`)))
			child.stdout.on('data', (chunk) => {
				text += chunk
				if (text.includes('"id":2')) resolve(text)
			})
		})
		const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
		const params = { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
		send({ id: 1, method: 'initialize', params })
		send({ method: 'notifications/initialized' })
		send({ id: 2, method: 'tools/call', params: { name: 'evm_create_session', arguments: {} } })
		expect(await replies).toContain('31337')
		child.kill(signal)
		expect(await exited).toEqual({ code: 0, by: null })
	})
})
