/**
 * Wire interoperability with the standalone CLI in evmts/tevm-cli, which still runs the 1.x JavaScript engine.
 * The two repositories cannot share a dependency graph (1.x and 2.x packages), so JSON-RPC over loopback HTTP is
 * the seam under test. The suite needs a built CLI and skips without one. See the package README for setup.
 */
import { type ChildProcess, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer as createRawServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createMemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { type Hex, keccak256, parseAbi } from 'viem'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHttpClient } from './createHttpClient.js'

const cliBin = process.env['TEVM_CLI_BIN'] ?? ''
const cliNode = process.env['TEVM_CLI_NODE'] ?? process.execPath
const timeout = 120_000

const reader = '0x0000000000000000000000000000000000000456'
const reverter = '0x0000000000000000000000000000000000000457'
/** Returns storage slot 0. */
const readerCode = '0x60005460005260206000f3'
/** Reverts with the 32-byte word 42. */
const reverterCode = '0x602a60005260206000fd'
const slot0 = `0x${'0'.repeat(64)}` as const
const word = (value: number): Hex => `0x${value.toString(16).padStart(64, '0')}`
const abi = parseAbi(['function answer() view returns (uint256)'])
const jsonAbi = JSON.stringify(abi)

type RpcMessage = { id?: unknown; method?: string; params?: unknown[]; result?: unknown; error?: unknown }
type Envelope = { ok: boolean; command: string; result?: any; error?: { message: string } }
type CliRun = { exitCode: number | null; stdout: string; stderr: string }

const readManifest = (file: string) =>
	JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; dependencies: Record<string, string> }

const scratch = () => mkdtempSync(path.join(tmpdir(), 'tevm-cli-interop-'))

const cliEnv = (sessions: string): NodeJS.ProcessEnv => ({
	...process.env,
	TEVM_JSON: 'false',
	TEVM_RPC: '',
	TEVM_SESSION: '',
	TEVM_SESSION_DIR: sessions,
})

/** Run the CLI without blocking this event loop, which also serves its JSON-RPC requests. */
const runCli = async (args: string[], sessions = scratch()): Promise<CliRun> => {
	const child = spawn(cliNode, [cliBin, ...args, '--json'], {
		env: cliEnv(sessions),
		stdio: ['ignore', 'pipe', 'pipe'],
		timeout: 60_000,
	})
	let stdout = ''
	let stderr = ''
	child.stdout.on('data', (chunk) => {
		stdout += chunk
	})
	child.stderr.on('data', (chunk) => {
		stderr += chunk
	})
	const [exitCode] = (await once(child, 'close')) as [number | null]
	return { exitCode, stdout, stderr }
}

const cli = async (args: string[], sessions?: string): Promise<Envelope> => {
	const run = await runCli(args, sessions)
	try {
		return JSON.parse(run.stdout) as Envelope
	} catch (cause) {
		throw new Error(`tevm ${args.join(' ')} exited ${run.exitCode} without JSON: ${run.stdout}${run.stderr}`, { cause })
	}
}

const cliResult = async (args: string[], sessions?: string) => {
	const envelope = await cli(args, sessions)
	expect(envelope, JSON.stringify(envelope)).toMatchObject({ ok: true })
	return envelope.result
}

const listen = async (server: Server) => {
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	return `http://127.0.0.1:${(server.address() as { port: number }).port}`
}

const close = (server: Server) =>
	new Promise<void>((resolve) => {
		server.close(() => resolve())
		server.closeAllConnections()
	})

/** Start this repository's native engine and server with fixed accounts, code, and storage. */
const startNative = async () => {
	const engine = createMemoryClient()
	const server = createServer(engine)
	const url = await listen(server)
	const client = createHttpClient({ url })
	await client.tevm.setAccount({ address: reader, balance: 42n, nonce: 7n, deployedBytecode: readerCode })
	await client.request({ method: 'anvil_setStorageAt' as never, params: [reader, slot0, word(42)] as never })
	await client.tevm.setAccount({ address: reverter, deployedBytecode: reverterCode })
	return {
		url,
		client,
		stop: async () => {
			await close(server)
			await engine.tevmClose()
		},
	}
}

/** Forward JSON-RPC to `target`, replacing the results of one method. */
const startTamperingProxy = async (target: string, method: string, replace: (message: RpcMessage) => unknown) => {
	let tampered = 0
	const server = createRawServer(async (request, response) => {
		let body = ''
		for await (const chunk of request) body += chunk
		const upstream = await fetch(target, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body,
		})
		const sent = JSON.parse(body) as RpcMessage | RpcMessage[]
		const received = (await upstream.json()) as RpcMessage | RpcMessage[]
		const methods = new Map([sent].flat().map((message) => [message.id, message.method]))
		for (const message of [received].flat()) {
			if (methods.get(message.id) !== method) continue
			message.result = replace(message)
			tampered++
		}
		response.writeHead(upstream.status, { 'content-type': 'application/json' }).end(JSON.stringify(received))
	})
	return { url: await listen(server), count: () => tampered, stop: () => close(server) }
}

/**
 * Compare three independent readings of the same contract. `read-contract` returns the server's `eth_call`,
 * `call` downloads state and executes it in the CLI's own engine, and the code hash comes from `eth_getProof`.
 */
const audit = async (url: string) => {
	const read = await cliResult([
		'read-contract',
		...['--address', reader, '--abi', jsonAbi, '--function-name', 'answer', '--rpc', url, '--run'],
	])
	const call = await cliResult(['call', '--to', reader, '--rpc', url, '--run'])
	const account = await cliResult(['get-account', '--address', reader, '--rpc', url, '--run'])
	const problems: string[] = []
	if (BigInt(read) !== BigInt(call.rawData)) problems.push('execution')
	if (keccak256(account.deployedBytecode) !== account.codeHash) problems.push('codeHash')
	return { read, call, account, problems }
}

describe.skipIf(cliBin === '')('evmts/tevm-cli interoperability', () => {
	it('pins the version drift that makes JSON-RPC the only shared interface', () => {
		const partner = readManifest(path.resolve(path.dirname(cliBin), '../package.json'))
		const engine = readManifest(createRequire(cliBin).resolve('@tevm/memory-client/package.json'))
		const own = readManifest(path.resolve(import.meta.dirname, '../../memory-client/package.json'))
		expect(partner).toMatchObject({ name: '@tevm/cli', version: '1.0.0' })
		// When these majors meet, the CLI has moved to the native engine: replace the drift expectations below.
		expect(engine.version).toMatch(/^1\./)
		expect(own.version).toMatch(/^2\./)
		expect(partner.dependencies['@tevm/memory-client']).toMatch(/^\^1\./)
	})

	describe('the 1.x CLI against the native server', () => {
		let native: Awaited<ReturnType<typeof startNative>>
		beforeAll(async () => {
			native = await startNative()
		}, timeout)
		afterAll(() => native?.stop())

		it(
			'reads the same account and execution result through both engines',
			async () => {
				const { read, call, account, problems } = await audit(native.url)
				expect(problems).toEqual([])
				expect(read).toBe('42')
				expect(call.rawData).toBe(word(42))
				expect(account).toMatchObject({ balance: '42', nonce: '7', deployedBytecode: readerCode })
				expect(account.codeHash).toBe(keccak256(readerCode))
			},
			timeout,
		)

		it(
			'surfaces native reverts and unreachable servers as failures',
			async () => {
				const call = await runCli(['call', '--to', reverter, '--rpc', native.url, '--run'])
				expect(call.exitCode).toBe(1)
				expect(JSON.parse(call.stdout)).toMatchObject({ ok: false, command: 'call' })
				expect(JSON.parse(call.stdout).error.message).toContain('revert')

				const unused = createRawServer()
				const unreachable = await listen(unused)
				await close(unused)
				const read = await runCli(['get-chain-id', '--rpc', unreachable, '--run'])
				expect(read.exitCode).toBe(1)
				expect(JSON.parse(read.stdout)).toMatchObject({ ok: false, command: 'get-chain-id' })
				// CLI 1.0.0 crashes here with an unhandled rejection and no JSON envelope, so assert only the failure.
				const fork = await runCli(['call', '--to', reader, '--rpc', unreachable, '--run'])
				expect(fork.exitCode).not.toBe(0)
				expect(fork.stdout).not.toContain('"ok": true')
			},
			timeout,
		)

		it(
			'detects a wrong eth_call result and substituted bytecode',
			async () => {
				const wrongCall = await startTamperingProxy(native.url, 'eth_call', () => word(43))
				// PUSH1 43 PUSH1 0 MSTORE PUSH1 32 PUSH1 0 RETURN
				const wrongCode = await startTamperingProxy(native.url, 'eth_getCode', () => '0x602b60005260206000f3')
				try {
					const call = await audit(wrongCall.url)
					expect(wrongCall.count()).toBeGreaterThan(0)
					expect(call.read).toBe('43')
					expect(call.call.rawData).toBe(word(42))
					expect(call.problems).toEqual(['execution'])

					const code = await audit(wrongCode.url)
					expect(wrongCode.count()).toBeGreaterThan(0)
					expect(code.problems).toEqual(['execution', 'codeHash'])
				} finally {
					await wrongCall.stop()
					await wrongCode.stop()
				}
			},
			timeout,
		)

		it(
			'keeps a session pinned while the server advances, and never writes to the server',
			async () => {
				const sessions = scratch()
				const recipient = '0x0000000000000000000000000000000000000458'
				const balance = ['action', 'get-balance', '--address', recipient, '--session', 'pin', '--run']
				// Change state with transactions. `@evmts/zevm` 0.2.0 drops `anvil_set*` edits from blocks behind the head.
				const transfer = (value: bigint) => native.client.tevm.call({ to: recipient, value, addToBlockchain: true })
				await transfer(42n)
				const session = await cliResult(['session', 'pin', '--fork', native.url], sessions)
				expect(session).toMatchObject({ version: 1, forkBlock: '1' })
				await transfer(57n)
				expect(await native.client.getBlockNumber()).toBe(2n)
				expect(await cliResult(balance, sessions)).toBe('42')
				await cliResult(
					['set-account', '--address', recipient, '--balance', '5', '--session', 'pin', '--run'],
					sessions,
				)
				expect(await cliResult(balance, sessions)).toBe('5')
				expect(await native.client.getBalance({ address: recipient })).toBe(99n)
			},
			timeout,
		)

		it(
			'rejects session files across the version 1 and version 2 formats',
			async () => {
				const sessions = scratch()
				const file = path.join(sessions, 'shared.json')
				// The in-repository 2.x CLI and the 1.x CLI share a package name and a default session directory.
				const { readSession, writeSession } = await import(
					new URL('../../../cli/src/utils/session.ts', import.meta.url).href
				)
				const state = await native.client.tevm.dumpState()
				writeSession({ version: 2, name: 'shared', blockNumber: '0', updatedAt: 'fixed', state }, sessions)
				const before = readFileSync(file, 'utf8')
				const args = ['get-account', '--address', reader, '--session', 'shared', '--run']
				const newer = await cli(args, sessions)
				expect(newer.ok).toBe(false)
				expect(newer.error?.message).toContain('Unsupported or invalid TEVM session file')
				expect(readFileSync(file, 'utf8')).toBe(before)

				await cliResult(['session', 'legacy', '--local'], sessions)
				expect(() => readSession('legacy', sessions)).toThrow('Unsupported or invalid TEVM session file')
			},
			timeout,
		)

		it(
			'produces an identical transcript from two fresh engines',
			async () => {
				const transcript = async () => {
					const fresh = await startNative()
					try {
						const block = await cliResult(['get-block', '--rpc', fresh.url, '--run'])
						const gas = await cliResult(['estimate-gas', '--to', reader, '--rpc', fresh.url, '--run'])
						return JSON.stringify({ block, gas, audit: await audit(fresh.url) })
					} finally {
						await fresh.stop()
					}
				}
				const digest = (value: string) => createHash('sha256').update(value).digest('hex')
				const first = await transcript()
				const second = await transcript()
				expect(second).toBe(first)
				expect(digest(second)).toBe(digest(first))
				const report = process.env['TEVM_CLI_INTEROP_REPORT']
				if (report) writeFileSync(report, `${digest(first)}\n${first}\n`)
			},
			timeout,
		)
	})

	describe('the native packages against `tevm serve` 1.x', () => {
		let child: ChildProcess
		let url: string
		beforeAll(async () => {
			const reservation = createRawServer()
			url = await listen(reservation)
			await close(reservation)
			const args = ['serve', '--host', '127.0.0.1', '--port', new URL(url).port, '--json']
			child = spawn(cliNode, [cliBin, ...args], { env: cliEnv(scratch()), stdio: ['ignore', 'pipe', 'inherit'] })
			await Promise.race([
				once(child.stdout!, 'data'),
				once(child, 'exit').then(([code]) => Promise.reject(new Error(`tevm serve exited ${code}`))),
			])
			const client = createHttpClient({ url })
			await client.tevm.setAccount({ address: reader, balance: 42n, nonce: 7n, deployedBytecode: readerCode })
			await client.request({ method: 'anvil_setStorageAt' as never, params: [reader, slot0, word(42)] as never })
		}, timeout)
		afterAll(async () => {
			if (child.exitCode !== null) return
			const exited = once(child, 'exit')
			child.kill('SIGTERM')
			await exited
		})

		it('drives account, contract, and mining helpers over HTTP', async () => {
			const client = createHttpClient({ url })
			expect(await client.getChainId()).toBe(900)
			expect(await client.getBalance({ address: reader })).toBe(42n)
			expect((await client.tevm.contract({ address: reader, abi, functionName: 'answer' })).data).toBe(42n)
			const height = await client.getBlockNumber()
			await client.tevm.mine({ blocks: 2 })
			expect(await client.getBlockNumber()).toBe(height + 2n)
		})

		it('reports unsupported methods and incompatible state instead of accepting them', async () => {
			const client = createHttpClient({ url })
			await expect(client.tevm.getAccount({ address: reader })).rejects.toMatchObject({ code: -32601 })
			// 1.x dumps an account map, while 2.x dumps an opaque hex blob.
			expect(await client.tevm.dumpState()).toHaveProperty('state')
			const native = await startNative()
			try {
				const blob = await native.client.tevm.dumpState()
				expect(blob).toMatch(/^0x[0-9a-f]+$/)
				await expect(client.tevm.loadState(blob)).rejects.toThrow()
				await expect(native.client.tevm.loadState((await client.tevm.dumpState()) as Hex)).rejects.toMatchObject({
					code: -32602,
				})
			} finally {
				await native.stop()
			}
			expect(await client.getBalance({ address: reader })).toBe(42n)
		})

		it('normalizes compact 1.x storage words when the native engine forks the CLI server', async () => {
			const client = createHttpClient({ url })
			// Ethereum JSON-RPC requires a 32-byte word. CLI 1.x returns the shortest whole-byte form.
			expect(await client.getStorageAt({ address: reader, slot: slot0 })).toBe('0x2a')
			// Native forking blocks this event loop, which is safe because the upstream is another process.
			const fork = createMemoryClient({ fork: { url } })
			try {
				expect(await fork.getStorageAt({ address: reader, slot: slot0 })).toBe(word(42))
				expect((await fork.tevmCall({ to: reader })).rawData).toBe(word(42))
				expect(await fork.getTransactionCount({ address: reader })).toBe(7)
			} finally {
				await fork.tevmClose()
			}
		})
	})
})
