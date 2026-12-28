import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { privateKeyToAccount } from 'viem/accounts'
import { describe, expect, it, vi } from 'vitest'

const cliPath = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const packageDirectory = fileURLToPath(new URL('../../', import.meta.url))

type CliOutput = {
	ok: boolean
	command: string
	result?: unknown
	error?: { message: string }
	session?: string
}

function runCliProcess(args: string[], cwd: string, sessionDirectory: string) {
	const result = spawnSync(process.execPath, [cliPath, ...args], {
		cwd,
		encoding: 'utf8',
		env: {
			...process.env,
			TEVM_JSON: 'false',
			TEVM_SESSION: '',
			TEVM_SESSION_DIR: sessionDirectory,
		},
		timeout: 60_000,
	})
	if (result.error) {
		throw result.error
	}
	return result
}

function runCli(args: string[], cwd: string, sessionDirectory: string): CliOutput {
	const result = runCliProcess(args, cwd, sessionDirectory)
	const output = result.stdout.trim()
	if (!output) {
		throw new Error(`CLI produced no JSON. stderr: ${result.stderr}`)
	}
	return JSON.parse(output) as CliOutput
}

const optimismRpc = process.env['TEVM_RPC_URLS_OPTIMISM']?.split(',')[0] ?? ''
const mainnetRpc = process.env['TEVM_RPC_URLS_MAINNET']?.split(',')[0] ?? ''
const testAddress = '0x00000000000000000000000000000000000000aa'
const weth = '0x4200000000000000000000000000000000000006'
const zeroAddress = '0x0000000000000000000000000000000000000000'
const zeroHash = '0x0000000000000000000000000000000000000000000000000000000000000000'
const answerAbi = JSON.stringify([
	{
		inputs: [],
		name: 'answer',
		outputs: [{ name: '', type: 'uint256' }],
		stateMutability: 'view',
		type: 'function',
	},
])

function expectOk<Result = unknown>(output: CliOutput, command: string): Result {
	expect(output, output.error?.message).toMatchObject({ ok: true, command })
	return output.result as Result
}

async function freePort() {
	const server = createServer()
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	const address = server.address()
	if (!address || typeof address === 'string') {
		throw new Error('Could not allocate a test port')
	}
	await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
	return address.port
}

describe('CLI integration', () => {
	it('mutates and reads persistent local state through the public commands', () => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-integration-'))
		const sessions = path.join(scratch, 'sessions')

		expect(runCli(['session', 'local', '--local', '--json'], packageDirectory, sessions).ok).toBe(true)
		expect(
			expectOk(runCli(['get-chain-id', '--session', 'local', '--json'], packageDirectory, sessions), 'get-chain-id'),
		).toBe(31337)

		expectOk(
			runCli(
				[
					'set-account',
					'--address',
					testAddress,
					'--balance',
					'1000000000000000000',
					'--nonce',
					'7',
					'--session',
					'local',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'set-account',
		)
		expect(
			expectOk(
				runCli(
					['action', 'get-balance', '--address', testAddress, '--session', 'local', '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'get-balance',
			),
		).toBe('1000000000000000000')

		expectOk(
			runCli(
				['set-code', '--address', testAddress, '--bytecode', '0x6000', '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'set-code',
		)
		expectOk(
			runCli(
				['set-nonce', '--address', testAddress, '--nonce', '9', '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'set-nonce',
		)
		expectOk(
			runCli(
				[
					'set-storage-at',
					'--address',
					testAddress,
					'--index',
					'0x0',
					'--value',
					'42',
					'--session',
					'local',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'set-storage-at',
		)

		const account = expectOk(
			runCli(
				['get-account', '--address', testAddress, '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'get-account',
		)
		expect(account).toMatchObject({ balance: '1000000000000000000', deployedBytecode: '0x6000', nonce: '9' })
		expect(
			expectOk(
				runCli(
					['get-bytecode', '--address', testAddress, '--session', 'local', '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'get-bytecode',
			),
		).toBe('0x6000')
		expect(
			expectOk(
				runCli(
					['get-storage-at', '--address', testAddress, '--slot', '0x0', '--session', 'local', '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'get-storage-at',
			),
		).toBe(`0x${'0'.repeat(62)}2a`)

		const mined = runCli(['mine', '--block-count', '2', '--session', 'local', '--json'], packageDirectory, sessions)
		expect(mined).toMatchObject({ ok: true, command: 'mine', session: 'local' })
		const height = runCli(['get-block-number', '--session', 'local', '--json'], packageDirectory, sessions)
		expect(height.result).toBe('2')

		const stateFile = path.join(scratch, 'state.json')
		const dumped = expectOk(
			runCli(
				['dump-state', '--output-file', stateFile, '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'dump-state',
		)
		expect(dumped).toMatch(/^0x[0-9a-f]+$/)
		expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toBe(dumped)
		expectOk(
			runCli(
				['load-state', '--state-file', stateFile, '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'load-state',
		)
	}, 180_000)

	it.for([
		{ args: ['compile'], tool: 'solc' },
		{ args: ['generate', 'contract'], tool: '@tevm/base-bundler' },
	])(
		'exits with status 1 in human output when $tool is missing',
		({ args, tool }, { onTestFinished }) => {
			const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-missing-tools-'))
			onTestFinished(() => rmSync(scratch, { recursive: true, force: true }))
			mkdirSync(path.join(scratch, 'src'))
			writeFileSync(path.join(scratch, 'package.json'), JSON.stringify({ private: true }))
			writeFileSync(path.join(scratch, 'src', 'Counter.sol'), 'pragma solidity ^0.8.20; contract Counter {}')

			const result = runCliProcess(args, scratch, path.join(scratch, 'sessions'))
			const output = result.stdout + result.stderr
			expect(result.status, output).toBe(1)
			expect(output).toContain(`Install ${tool} in the project devDependencies`)
		},
		60_000,
	)

	it('creates, compiles, generates, and type-checks a real Solidity project', ({ onTestFinished }) => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-create-'))
		const sessions = path.join(scratch, 'sessions')
		const project = path.join(scratch, 'app')
		onTestFinished(() => rmSync(scratch, { recursive: true, force: true }))
		const output = runCli(['create', project, '--json'], packageDirectory, sessions)

		expect(output).toMatchObject({
			ok: true,
			command: 'create',
			result: { path: project },
		})
		expect(existsSync(path.join(project, 'src', 'Counter.sol'))).toBe(true)

		const manifest = JSON.parse(readFileSync(path.join(project, 'package.json'), 'utf8'))
		const tools = ['solc', '@tevm/base-bundler', '@tevm/bundler-cache', '@tevm/config']
		for (const tool of tools) {
			expect(manifest.devDependencies).toHaveProperty([tool])
			expect(manifest.dependencies).not.toHaveProperty([tool])
		}
		expect(runCli(['compile', '--json'], project, sessions)).toMatchObject({
			ok: false,
			error: { message: expect.stringContaining('Install solc in the project devDependencies') },
		})
		for (const tool of tools) {
			const installed = path.join(project, 'node_modules', tool)
			mkdirSync(path.dirname(installed), { recursive: true })
			symlinkSync(path.join(packageDirectory, 'node_modules', tool), installed, 'junction')
		}

		const compile = expectOk<{ artifacts: string[] }>(runCli(['compile', '--json'], project, sessions), 'compile')
		expect(compile.artifacts).toContain('artifacts/Counter.json')
		const artifact = JSON.parse(readFileSync(path.join(project, 'artifacts', 'Counter.json'), 'utf8'))
		expect(artifact.abi.some((item: { name?: string }) => item.name === 'increment')).toBe(true)
		expect(artifact.bytecode).toMatch(/^0x[0-9a-f]+$/)

		const generated = expectOk<{ files: string[] }>(
			runCli(['generate', 'contract', 'Counter', '--dir', project, '--force', '--json'], project, sessions),
			'generate',
		)
		expect(generated.files).toContain(path.join(project, 'src', 'Counter.sol.ts'))
		expect(readFileSync(path.join(project, 'src', 'Counter.sol.ts'), 'utf8')).toContain('createContract')
		const externalSource = path.join(scratch, 'Counter.sol')
		writeFileSync(externalSource, readFileSync(path.join(project, 'src', 'Counter.sol')))
		expect(
			expectOk(runCli(['sol', externalSource, '--function', 'number', '--json'], project, sessions), 'sol'),
		).toMatchObject({ contract: 'Counter', address: expect.stringMatching(/^0x[0-9a-f]{40}$/i), data: '0' })

		symlinkSync(
			path.join(packageDirectory, 'node_modules', 'typescript'),
			path.join(project, 'node_modules', 'typescript'),
			'junction',
		)
		writeFileSync(
			path.join(project, 'tsconfig.cli.json'),
			`${JSON.stringify({ compilerOptions: { noEmit: true, strict: true }, include: ['check.ts'] }, null, 2)}\n`,
		)
		writeFileSync(path.join(project, 'check.ts'), 'const answer: number = 42\nvoid answer\n')
		const tsc = expectOk<{ exitCode: number }>(
			runCli(['tsc', '--project', 'app/tsconfig.cli.json', '--check', '--json'], scratch, sessions),
			'tsc',
		)
		expect(tsc.exitCode).toBe(0)
		expect(runCli(['tsc', '--check', '--json'], scratch, sessions)).toMatchObject({
			ok: false,
			error: { message: expect.stringContaining('Install typescript in the project devDependencies') },
		})
	}, 180_000)

	it('deploys and exercises contracts, filters, access lists, simulations, and multicalls', () => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-contracts-'))
		const sessions = path.join(scratch, 'sessions')
		runCli(['session', 'local', '--local', '--json'], packageDirectory, sessions)
		const deployed = expectOk<{ createdAddress: string }>(
			runCli(
				[
					'deploy',
					'--bytecode',
					'0x600a600c600039600a6000f3602a60005260206000f3',
					'--session',
					'local',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'deploy',
		)
		expect(deployed.createdAddress).toMatch(/^0x[0-9A-Fa-f]{40}$/)
		const address = deployed.createdAddress

		const call = expectOk<{ rawData: string }>(
			runCli(['call', '--to', address, '--session', 'local', '--run', '--json'], packageDirectory, sessions),
			'call',
		)
		expect(call.rawData).toBe(`0x${'0'.repeat(62)}2a`)

		const contract = expectOk<{ data: string }>(
			runCli(
				[
					'contract',
					'--to',
					address,
					'--abi',
					answerAbi,
					'--function-name',
					'answer',
					'--session',
					'local',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'contract',
		)
		expect(contract.data).toBe('42')
		expect(
			expectOk(
				runCli(
					[
						'read-contract',
						'--address',
						address,
						'--abi',
						answerAbi,
						'--function-name',
						'answer',
						'--session',
						'local',
						'--run',
						'--json',
					],
					packageDirectory,
					sessions,
				),
				'read-contract',
			),
		).toBe('42')

		const contracts = JSON.stringify([{ address, abi: JSON.parse(answerAbi), functionName: 'answer' }])
		const multicall = expectOk<string[]>(
			runCli(
				['multicall', '--contracts', contracts, '--session', 'local', '--run', '--json'],
				packageDirectory,
				sessions,
			),
			'multicall',
		)
		expect(multicall[0]).toBe('42')

		expect(
			expectOk<{ gasUsed: string }>(
				runCli(
					['action', 'create-access-list', '--to', address, '--session', 'local', '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'create-access-list',
			).gasUsed,
		).toMatch(/^\d+$/)
		const simulated = expectOk<{ results: { status: string; data: string }[] }>(
			runCli(
				[
					'action',
					'simulate-calls',
					'--calls',
					JSON.stringify([{ to: address, data: '0x' }]),
					'--session',
					'local',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'simulate-calls',
		)
		expect(simulated.results[0]).toMatchObject({ status: 'success', data: `0x${'0'.repeat(62)}2a` })

		for (const [command, extra] of [
			['create-block-filter', []],
			['create-event-filter', ['--address', address, '--from-block', 'latest', '--to-block', 'latest']],
			['create-contract-event-filter', ['--address', address, '--from-block', 'latest', '--to-block', 'latest']],
		] as const) {
			const filter = expectOk<{ id: string }>(
				runCli([command, ...extra, '--session', 'local', '--run', '--json'], packageDirectory, sessions),
				command,
			)
			expect(filter.id).toMatch(/^0x(?:0|[1-9a-f][0-9a-f]*)$/)
		}

		const unfunded = runCli(
			[
				'call',
				'--to',
				'0x0000000000000000000000000000000000000000',
				'--from',
				'0x00000000000000000000000000000000000000aa',
				'--session',
				'local',
				'--json',
			],
			packageDirectory,
			sessions,
		)
		expect(unfunded).toMatchObject({
			ok: true,
			command: 'call',
			session: 'local',
		})
	}, 240_000)

	it.skipIf(!optimismRpc)(
		'matches pinned Optimism RPC data and exact JSON shapes',
		() => {
			const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-rpc-'))
			const sessions = path.join(scratch, 'sessions')
			const block = expectOk<{ hash: string }>(
				runCli(
					['get-block', '--block-number', '130000000', '--rpc', optimismRpc, '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'get-block',
			)
			expect(block).toMatchObject({
				number: '130000000',
				hash: '0xaf131f54209291613f0b74e61903405ea84bf30368ea5c6cf787992351ad843d',
				stateRoot: '0xcc699442b96e42f638a8f4992c6beb4f5e9b289807de93e1ffe51cd1a694b5c0',
			})

			const transaction = expectOk(
				runCli(
					[
						'get-transaction',
						'--hash',
						'0xae542f6973baf73afc935c37c99d9529792bc94d27e8d1ebc3df8a2a94a91343',
						'--rpc',
						optimismRpc,
						'--run',
						'--json',
					],
					packageDirectory,
					sessions,
				),
				'get-transaction',
			)
			expect(transaction).toMatchObject({ blockHash: block.hash, blockNumber: '130000000' })

			expect(
				expectOk(
					runCli(
						[
							'get-storage-at',
							'--address',
							weth,
							'--slot',
							'0x0',
							'--block-number',
							'130000000',
							'--rpc',
							optimismRpc,
							'--run',
							'--json',
						],
						packageDirectory,
						sessions,
					),
					'get-storage-at',
				),
			).toBe('0x577261707065642045746865720000000000000000000000000000000000001a')

			const bytecode = expectOk(
				runCli(
					['get-bytecode', '--address', weth, '--block-number', '130000000', '--rpc', optimismRpc, '--run', '--json'],
					packageDirectory,
					sessions,
				),
				'get-bytecode',
			)
			expect(bytecode).toMatch(/^0x6080604052[0-9a-f]+$/)
			expect(
				expectOk(
					runCli(['get-chain-id', '--rpc', optimismRpc, '--run', '--json'], packageDirectory, sessions),
					'get-chain-id',
				),
			).toBe(10)
			expect(
				BigInt(
					expectOk<string>(
						runCli(['get-gas-price', '--rpc', optimismRpc, '--run', '--json'], packageDirectory, sessions),
						'get-gas-price',
					),
				),
			).toBeGreaterThan(0n)
			expect(
				BigInt(
					expectOk<string>(
						runCli(
							['estimate-gas', '--to', weth, '--data', '0x06fdde03', '--rpc', optimismRpc, '--run', '--json'],
							packageDirectory,
							sessions,
						),
						'estimate-gas',
					),
				),
			).toBeGreaterThan(21_000n)
			const fees = expectOk<{ maxFeePerGas: string }>(
				runCli(['estimate-fees-per-gas', '--rpc', optimismRpc, '--run', '--json'], packageDirectory, sessions),
				'estimate-fees-per-gas',
			)
			expect(BigInt(fees.maxFeePerGas)).toBeGreaterThan(0n)
		},
		240_000,
	)

	it.skipIf(!mainnetRpc)(
		'resolves ENS records against a pinned mainnet block',
		() => {
			const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-ens-'))
			const sessions = path.join(scratch, 'sessions')
			const blockArgs = ['--block-number', '23100000', '--rpc', mainnetRpc, '--run', '--json']
			expect(
				expectOk<string>(
					runCli(['get-ens-address', '--name', 'vitalik.eth', ...blockArgs], packageDirectory, sessions),
					'get-ens-address',
				).toLowerCase(),
			).toBe('0xd8da6bf26964af9d7eed9e03e53415d37aa96045')
			expect(
				expectOk(
					runCli(
						['get-ens-name', '--address', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', ...blockArgs],
						packageDirectory,
						sessions,
					),
					'get-ens-name',
				),
			).toBe('vitalik.eth')
			expect(
				expectOk(
					runCli(['get-ens-text', '--name', 'vitalik.eth', '--key', 'url', ...blockArgs], packageDirectory, sessions),
					'get-ens-text',
				),
			).toContain('vitalik')
		},
		180_000,
	)

	it('sends a genuinely signed raw transaction to a local session', async () => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-raw-'))
		const sessions = path.join(scratch, 'sessions')
		runCli(['session', 'raw', '--local', '--json'], packageDirectory, sessions)
		const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
		const serialized = await account.signTransaction({
			chainId: 31337,
			gas: 21_000n,
			gasPrice: 1_000_000_000n,
			nonce: 0,
			to: testAddress,
			value: 1n,
		})
		const hash = expectOk(
			runCli(
				[
					'action',
					'send-raw-transaction',
					'--serialized-transaction',
					serialized,
					'--session',
					'raw',
					'--run',
					'--json',
				],
				packageDirectory,
				sessions,
			),
			'send-raw-transaction',
		)
		expect(hash).toMatch(/^0x[0-9a-f]{64}$/)
	}, 120_000)

	it.each([
		[['action', 'get-balance'], '--address', '0xA0Cf798816D4b9b9866b5330EEa46a18382f251e'],
		[['get-bytecode'], '--address', zeroAddress],
		[['get-storage-at', '--slot', '0x0'], '--address', zeroAddress],
		[['get-storage-at', '--address', testAddress], '--slot', zeroHash],
		[['get-transaction'], '--hash', zeroHash],
		[
			['action', 'send-raw-transaction'],
			'--serialized-transaction',
			'0x02f850018203118080825208808080c080a04012522854168b27e5dc3d5839bab5e6b39e1a0ffd343901ce1622e3d64b48f1a04e00902ae0502c4728cbf12156290df99c3ed7de85b1dbfe20b5c36931733a33',
		],
		[['get-ens-address'], '--name', 'vitalik.eth'],
		[['get-ens-name'], '--address', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'],
		[['get-ens-text', '--key', 'avatar'], '--name', 'vitalik.eth'],
		[['get-ens-text', '--name', 'tevm.eth'], '--key', 'url'],
		[['estimate-gas'], '--to', zeroAddress],
		[['action', 'create-access-list'], '--to', '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'],
		[['action', 'simulate-calls'], '--calls', '0xcb98643b8786950F0461f3B0edf99D88F274574D'],
	])(
		'%j needs %s in a direct run and offers a placeholder in the editor',
		(args, missing, placeholder) => {
			const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-read-inputs-'))
			for (const name of [
				'ADDRESS',
				'SLOT',
				'HASH',
				'SERIALIZED_TRANSACTION',
				'NAME',
				'KEY',
				'TO',
				'CALLS',
				'RUN',
				'LOCAL',
			]) {
				vi.stubEnv(`TEVM_${name}`, undefined)
			}
			// Print the generated script, then fail so the CLI does not execute it.
			vi.stubEnv('EDITOR', `sh -c 'cat "$1"; exit 1' sh`)
			try {
				expect(runCli([...args, '--local', '--json'], packageDirectory, scratch)).toMatchObject({
					ok: false,
					error: { message: `Missing required option ${missing}` },
				})
				expect(runCliProcess(args, packageDirectory, scratch).stdout).toContain(JSON.stringify(placeholder))
			} finally {
				vi.unstubAllEnvs()
				rmSync(scratch, { recursive: true, force: true })
			}
		},
		60_000,
	)

	it('reports missing direct inputs before trying the RPC endpoint', ({ onTestFinished }) => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-before-rpc-'))
		onTestFinished(() => {
			vi.unstubAllEnvs()
			rmSync(scratch, { recursive: true, force: true })
		})
		for (const name of ['ADDRESS', 'LOCAL', 'SUBMIT', 'QUEUE']) {
			vi.stubEnv(`TEVM_${name}`, undefined)
		}
		const args = ['action', 'get-balance', '--rpc', 'http://127.0.0.1:1', '--run', '--json']
		expect(runCli(args, packageDirectory, scratch)).toMatchObject({
			ok: false,
			error: { message: 'Missing required option --address' },
		})
	}, 60_000)

	it('selects the call tracer from TEVM_TRACER unless --tracer is passed', ({ onTestFinished }) => {
		const scratch = mkdtempSync(path.join(tmpdir(), 'tevm-cli-tracer-'))
		vi.stubEnv('TEVM_TRACER', 'opcode')
		vi.stubEnv('TEVM_SUBMIT', undefined)
		vi.stubEnv('TEVM_QUEUE', undefined)
		onTestFinished(() => {
			vi.unstubAllEnvs()
			rmSync(scratch, { recursive: true, force: true })
		})
		const call = ['call', '--to', testAddress, '--trace', '--local', '--json']
		expect(expectOk(runCli(call, packageDirectory, scratch), 'call')).toHaveProperty('structLogs')
		expect(expectOk(runCli([...call, '--tracer', 'callTracer'], packageDirectory, scratch), 'call')).toMatchObject({
			type: 'CALL',
		})
	}, 60_000)

	it('serves a working JSON-RPC endpoint', async () => {
		const port = await freePort()
		const child = spawn(
			process.execPath,
			[cliPath, 'serve', '--host', '127.0.0.1', '--port', String(port), '--chain-id', '900', '--json'],
			{
				cwd: packageDirectory,
				env: { ...process.env, TEVM_JSON: 'false' },
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		)
		let stderr = ''
		child.stderr.on('data', (chunk) => {
			stderr += chunk.toString()
		})
		try {
			let response: Response | undefined
			for (let attempt = 0; attempt < 80; attempt++) {
				try {
					response = await fetch(`http://127.0.0.1:${port}`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
					})
					if (response.ok) break
				} catch {
					await new Promise((resolve) => setTimeout(resolve, 100))
				}
			}
			if (!response) throw new Error(`Server did not start: ${stderr}`)
			expect(await response.json()).toEqual({
				jsonrpc: '2.0',
				id: 1,
				result: '0x384',
			})
		} finally {
			child.kill('SIGTERM')
			await Promise.race([
				new Promise<void>((resolve) => child.once('exit', () => resolve())),
				new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
			])
			if (child.exitCode === null) {
				child.kill('SIGKILL')
			}
		}
	}, 60_000)
})

it('rejects missing state mutation options without writing to a session', ({ onTestFinished }) => {
	const dir = mkdtempSync(path.join(tmpdir(), 'tevm-required-options-'))
	onTestFinished(() => {
		vi.unstubAllEnvs()
		rmSync(dir, { recursive: true, force: true })
	})
	for (const key of ['TEVM_ADDRESS', 'TEVM_BYTECODE', 'TEVM_NONCE']) vi.stubEnv(key, undefined)
	expectOk(runCli(['session', 'demo', '--local', '--json'], packageDirectory, dir), 'session')
	const file = path.join(dir, 'demo.json')
	const original = readFileSync(file, 'utf8')
	for (const [args, missing] of [
		[['set-code', '--address', testAddress], '--bytecode'],
		[['set-code', '--bytecode', '0x00'], '--address'],
		[['set-nonce', '--address', testAddress], '--nonce'],
		[['set-nonce', '--nonce', '0'], '--address'],
	] as const) {
		const result = runCliProcess([...args, '--session', 'demo', '--json'], packageDirectory, dir)
		expect(result.status).toBe(1)
		expect(JSON.parse(result.stdout).error.message).toContain(missing)
		expect(readFileSync(file, 'utf8')).toBe(original)
	}
}, 30_000)

it('keeps emitting JSON after compilation fails in watch mode', async ({ onTestFinished }) => {
	const dir = mkdtempSync(path.join(tmpdir(), 'tevm-watch-'))
	const src = path.join(dir, 'src')
	mkdirSync(src)
	mkdirSync(path.join(dir, 'node_modules'))
	symlinkSync(path.join(packageDirectory, 'node_modules', 'solc'), path.join(dir, 'node_modules', 'solc'), 'junction')
	const child = spawn(process.execPath, [cliPath, 'compile', '--watch', '--json'], { cwd: dir })
	let output = ''
	child.stdout.on('data', (chunk) => {
		output += chunk.toString()
	})
	onTestFinished(async () => {
		if (child.exitCode === null && child.signalCode === null) {
			const closed = new Promise((resolve) => child.once('close', resolve))
			child.kill()
			await closed
		}
		rmSync(dir, { recursive: true, force: true })
	})
	const readResult = (timeout: number) => vi.waitFor(() => JSON.parse(output) as CliOutput, { timeout })
	const nextResult = (source: string, timeout = 5000) => {
		output = ''
		writeFileSync(path.join(src, 'Changed.sol'), source)
		return readResult(timeout)
	}
	const empty = await readResult(5000)
	expect(empty).toMatchObject({ command: 'compile', ok: false })
	expect(empty.error?.message).toContain('No Solidity files')
	const changed = await nextResult('contract Changed {}', 10_000)
	expect(changed).toMatchObject({ command: 'compile', ok: true })
	expect(changed.result).toEqual({ artifacts: [path.join('artifacts', 'Changed.json')] })
	const failed = await nextResult('contract Changed { invalid')
	expect(failed).toMatchObject({ command: 'compile', ok: false })
	expect(failed.error?.message).toContain('ParserError')
	const recovered = await nextResult('contract Recovered {}')
	expect(recovered).toMatchObject({ command: 'compile', ok: true })
	expect(recovered.result).toEqual({ artifacts: [path.join('artifacts', 'Recovered.json')] })
	expect(existsSync(path.join(dir, 'artifacts', 'Recovered.json'))).toBe(true)
}, 30_000)

it('uses TEVM_TRACER unless overridden explicitly', ({ onTestFinished }) => {
	vi.stubEnv('TEVM_TRACER', 'opcode')
	onTestFinished(() => {
		vi.unstubAllEnvs()
	})
	const args = ['call', '--to', testAddress, '--local', '--trace', '--json']
	expect(runCli(args, packageDirectory, '').result).toHaveProperty('structLogs')
	expect(runCli([...args, '--tracer', 'callTracer'], packageDirectory, '').result).toHaveProperty('type')
}, 15_000)

it('publishes both CLI entry points with a Node shebang', () => {
	const manifest = JSON.parse(readFileSync(path.join(packageDirectory, 'package.json'), 'utf8'))
	expect(manifest.bin).toMatchObject({ tevm: 'dist/cli.js', cli: 'dist/cli.js' })
	expect(readFileSync(cliPath, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true)
})
