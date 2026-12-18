import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeErrorResult, parseAbi } from 'viem'
import { afterAll, describe, expect, it } from 'vitest'
import { decodeRevertReason } from './decodeRevertReason.js'
import {
	compileSolidity,
	createSessionManager,
	executeTool,
	SnapshotRestoreError,
	toJsonValue,
	toolSchemas,
} from './index.js'
import { loadProjectRemappings } from './loadProjectRemappings.js'
import { netAssetChanges } from './netAssetChanges.js'
import { resolveFunction } from './resolveFunction.js'
import { validateForkUrl } from './validateForkUrl.js'

const SESSION = '11111111-1111-4111-8111-111111111111'
const ADDR = '0x0000000000000000000000000000000000000123'
const ALICE = '0x00000000000000000000000000000000000a11ce'

describe('MCP session concurrency, lifecycle, and fork URL hardening', () => {
	it('serializes overlapping tool calls on the same session without snapshot collisions', async () => {
		const sessions = createSessionManager()
		try {
			const { handle } = await sessions.createLocal()
			const source = `
				pragma solidity ^0.8.0;
				contract Box {
					uint256 public value;
					function set(uint256 next) external { value = next; }
				}
			`
			const deployed: any = await executeTool('evm_deploy_contract', { session: handle, source }, sessions)
			await executeTool('evm_mine', { session: handle }, sessions)
			const [sim1, write, sim2]: any[] = await Promise.all([
				executeTool(
					'evm_simulate_bundle',
					{
						session: handle,
						calls: [{ to: deployed.contractAddress, signature: 'set(uint256)', args: ['111'] }],
					},
					sessions,
				),
				executeTool('evm_set_account', { session: handle, address: ALICE, balance: '12345' }, sessions),
				executeTool(
					'evm_simulate_bundle',
					{
						session: handle,
						calls: [{ to: deployed.contractAddress, signature: 'set(uint256)', args: ['222'] }],
					},
					sessions,
				),
			])
			expect(sim1.allSucceeded).toBe(true)
			expect(write).toEqual({ updated: true, address: ALICE })
			expect(sim2.allSucceeded).toBe(true)
			const account: any = await executeTool('evm_get_account', { session: handle, address: ALICE }, sessions)
			expect(account.balance).toBe('12345')
		} finally {
			await sessions.closeAll()
		}
	})

	it('pins active sessions against idle expiration and drains work before close', async () => {
		let now = 100
		const sessions = createSessionManager({ idleTtlMs: 10, now: () => now })
		try {
			const { handle } = await sessions.createLocal()
			const started = Promise.withResolvers<void>()
			const finish = Promise.withResolvers<void>()
			const activeWork = sessions.withSession(handle, async (client) => {
				started.resolve()
				await finish.promise
				return client.getChainId()
			})
			await started.promise
			// Advance past idle TTL while work is active; session must NOT be evicted.
			now = 10_000
			expect(sessions.size()).toBe(1)
			const closing = sessions.close(handle)
			finish.resolve()
			await expect(activeWork).resolves.toBe(31337)
			await expect(closing).resolves.toBe(true)
			expect(sessions.size()).toBe(0)
		} finally {
			await sessions.closeAll()
		}
	})

	it('validates manager limits and enforces fork URL / SSRF / blockNumber bounds', async () => {
		expect(() => createSessionManager({ idleTtlMs: Number.NaN })).toThrow(RangeError)
		expect(() => createSessionManager({ idleTtlMs: 0 })).toThrow(RangeError)
		expect(() => createSessionManager({ maximumSessions: 0 })).toThrow(RangeError)
		expect(() => createSessionManager({ maximumSessions: 1.5 })).toThrow(RangeError)

		const restricted = createSessionManager({ allowPrivateForkUrls: false })
		try {
			await expect(restricted.createFork({ url: 'http://169.254.169.254/latest/meta-data' })).rejects.toThrow(
				/cloud metadata/,
			)
			await expect(restricted.createFork({ url: 'http://127.0.0.1:8545' })).rejects.toThrow(/private\/loopback/)
			await expect(restricted.createFork({ url: 'https://user:pass@rpc.example' })).rejects.toThrow(/credentials/)
			await expect(
				restricted.createFork({
					url: 'https://rpc.example',
					blockNumber: (BigInt(Number.MAX_SAFE_INTEGER) + 1n).toString(),
				}),
			).rejects.toThrow(RangeError)
		} finally {
			await restricted.closeAll()
		}

		const allowlisted = createSessionManager({ allowedForkHosts: ['allowed.rpc.example'] })
		try {
			await expect(allowlisted.createFork({ url: 'https://other.rpc.example' })).rejects.toThrow(/allowedForkHosts/)
		} finally {
			await allowlisted.closeAll()
		}
	})
})

describe('MCP contract execution, prestate revert reporting, and payable deploy bundles', () => {
	const sessions = createSessionManager()
	afterAll(async () => {
		await sessions.closeAll()
	})

	it('estimates gas as the default sender for onlyOwner writes, reports native prestateTracer reverts, and tracks payable deploy ETH', async () => {
		const { handle } = await sessions.createLocal()
		const source = `
			pragma solidity ^0.8.0;
			contract OwnablePayable {
				address public immutable owner;
				uint256 public count;
				error NotOwner(address caller);
				constructor() payable { owner = msg.sender; }
				function bump() external {
					if (msg.sender != owner) revert NotOwner(msg.sender);
					count += 1;
				}
			}
		`
		const deployed: any = await executeTool('evm_deploy_contract', { session: handle, source }, sessions)
		await executeTool('evm_mine', { session: handle }, sessions)

		// Omitting `from` must use defaultSender for BOTH eth_estimateGas and eth_sendTransaction.
		const sent: any = await executeTool(
			'evm_send_transaction',
			{ session: handle, address: deployed.contractAddress, abi: deployed.abi, functionName: 'bump' },
			sessions,
		)
		expect(sent.txHash).toMatch(/^0x[0-9a-f]{64}$/)
		expect(BigInt(sent.estimatedGas)).toBeGreaterThan(21_000n)
		await executeTool('evm_mine', { session: handle }, sessions)

		// Native prestateTracer must report failed=true and decoded revertReason on reverting calls.
		const traced: any = await executeTool(
			'evm_trace_call',
			{
				session: handle,
				address: deployed.contractAddress,
				abi: deployed.abi,
				functionName: 'bump',
				from: ALICE,
				tracer: 'prestateTracer',
				diffMode: true,
			},
			sessions,
		)
		expect(traced.failed).toBe(true)
		expect(traced.revertReason).toMatch(/NotOwner: 0x00000000000000000000000000000000000a11ce/i)

		// Payable contract deployment inside evm_simulate_bundle must report ETH transfer to deployed address.
		const compiled = compileSolidity({ source })
		const bundle: any = await executeTool(
			'evm_simulate_bundle',
			{
				session: handle,
				calls: [{ data: compiled.bytecode, value: '1234' }],
			},
			sessions,
		)
		expect(bundle.allSucceeded).toBe(true)
		expect(bundle.results[0].contractAddress).toMatch(/^0x[0-9a-f]{40}$/i)
		expect(bundle.results[0].assetChanges).toEqual([
			{
				token: 'ETH',
				from: expect.any(String),
				to: expect.stringMatching(/^0x[0-9a-f]{40}$/i),
				amount: '1234',
			},
		])
	})

	it('does not corrupt rebasing/multiplier storage when dealing ERC-20 amount 0', async () => {
		const { handle } = await sessions.createLocal()
		const source = `
			pragma solidity ^0.8.0;
			contract ScaledToken {
				uint256 public multiplier = 2;
				mapping(address => uint256) public shares;
				constructor() { shares[address(0xa11ce)] = 5; }
				function balanceOf(address a) external view returns (uint256) { return shares[a] * multiplier; }
			}
		`
		const deployed: any = await executeTool('evm_deploy_contract', { session: handle, source }, sessions)
		await executeTool('evm_mine', { session: handle }, sessions)
		await expect(
			executeTool(
				'evm_deal_erc20',
				{ session: handle, token: deployed.contractAddress, holder: ALICE, amount: '0' },
				sessions,
			),
		).rejects.toThrow(/Pass the balances mapping slot explicitly/)
		const read: any = await executeTool(
			'evm_call_contract',
			{ session: handle, address: deployed.contractAddress, signature: 'multiplier() view returns (uint256)' },
			sessions,
		)
		expect(read.decodedOutput).toBe('2')
	})
})

describe('MCP compiler, TOML/symlink, JSON, ABI, and schema hardening', () => {
	it('ignores TOML comments and dangling lib/ symlinks in loadProjectRemappings', () => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), 'tevm-mcp-toml-')))
		try {
			mkdirSync(join(root, 'lib', 'real-lib', 'src'), { recursive: true })
			symlinkSync(join(root, 'nonexistent-target'), join(root, 'lib', 'broken-link'))
			writeFileSync(
				join(root, 'foundry.toml'),
				[
					'[profile.default]',
					'remappings = [',
					"  # [deprecated] don't break parser",
					'  # "@fake/=lib/fake/"',
					'  "@real/=lib/real-lib/src/", # inline comment',
					']',
				].join('\n'),
			)
			const remappings = loadProjectRemappings(root)
			expect(remappings).toContain('real-lib/=lib/real-lib/src/')
			expect(remappings).toContain('@real/=lib/real-lib/src/')
			expect(remappings.some((entry) => entry.includes('@fake'))).toBe(false)
		} finally {
			rmSync(root, { recursive: true, force: true })
		}
	})

	it('rejects prototype contract names and unlinked library bytecode in compileSolidity', () => {
		expect(() =>
			compileSolidity({ source: 'pragma solidity ^0.8.0; contract A {}', contractName: 'toString' }),
		).toThrow(/was not found/)
		expect(() =>
			compileSolidity({ source: 'pragma solidity ^0.8.0; contract A {}', contractName: 'constructor:toString' }),
		).toThrow(/was not found/)
		expect(() =>
			compileSolidity({
				source: `
					pragma solidity ^0.8.0;
					library ExtLib { function add(uint256 a, uint256 b) external pure returns (uint256) { return a + b; } }
					contract UsesLib { function f(uint256 x) external pure returns (uint256) { return ExtLib.add(x, 1); } }
				`,
				contractName: 'UsesLib',
			}),
		).toThrow(/requires external library linking/)
	})

	it('handles cycles, Dates, non-finite numbers, falsy causes, tuple reverts, tab signatures, and schema bounds', () => {
		const cyclic: Record<string, unknown> = {
			ok: true,
			drop: undefined,
			nan: Number.NaN,
			inf: Number.POSITIVE_INFINITY,
		}
		cyclic['self'] = cyclic
		const when = new Date('2026-01-02T03:04:05.000Z')
		expect(toJsonValue({ cyclic, when, err: new Error('fail', { cause: 0 }) })).toEqual({
			cyclic: { ok: true, nan: null, inf: null, self: '[Circular]' },
			when: '2026-01-02T03:04:05.000Z',
			err: { name: 'Error', message: 'fail', cause: 0 },
		})

		const resolved = resolveFunction(undefined, 'function\tvalue() view returns (uint256)', undefined, [])
		expect(resolved.functionName).toBe('value')
		expect(() => resolveFunction([{ type: 'function', name: 'bad' }], undefined, 'bad', [])).toThrow(/not found/)

		const tupleAbi = parseAbi(['error Bad((address who, uint256 amt) info)'])
		const encoded = encodeErrorResult({ abi: tupleAbi, errorName: 'Bad', args: [{ who: ADDR, amt: 5n }] })
		expect(decodeRevertReason(encoded, tupleAbi)).toBe(`Bad: {"who":"${ADDR}","amt":"5"}`)
		expect(decodeRevertReason('0x08c379a', tupleAbi)).toBeUndefined()
		expect(decodeRevertReason('0x08c379a0z', tupleAbi)).toBeUndefined()
		expect(decodeRevertReason('not-hex-at-all', tupleAbi)).toBeUndefined()

		expect(
			netAssetChanges([
				{ token: 'ETH', from: ALICE, to: ADDR, amount: 1n },
				{ token: 'ETH', from: ALICE.toUpperCase().replace('0X', '0x'), to: ADDR, amount: 2n },
			]),
		).toEqual([
			{ token: 'ETH', holder: ADDR, delta: 3n },
			{ token: 'ETH', holder: ALICE, delta: -3n },
		])

		expect(() => toolSchemas.evm_get_block.parse({ session: SESSION, blockHash: '0x1234' })).toThrow(/32-byte/)
		expect(() => toolSchemas.evm_get_transaction_receipt.parse({ session: SESSION, transactionHash: '0x' })).toThrow(
			/32-byte/,
		)
		expect(() => toolSchemas.evm_set_account.parse({ session: SESSION, address: ADDR, storage: {} })).toThrow(
			/at least one state field/,
		)
		expect(() => toolSchemas.evm_fork_chain.parse({ url: 'https://rpc.example', blockNumber: '9'.repeat(80) })).toThrow(
			/uint256/,
		)

		const err = new SnapshotRestoreError('0x9', { reason: 'evicted' })
		expect(err).toBeInstanceOf(SnapshotRestoreError)
		expect(err.meta).toEqual({ snapshotId: '0x9', reason: 'evicted' })

		// Exercise IPv4-mapped IPv6, NAT64, CGNAT, trailing-dot metadata, and URL policy branches directly.
		expect(() => validateForkUrl('not-a-url', { allowPrivateForkUrls: true })).toThrow(/Invalid fork URL/)
		expect(() => validateForkUrl('ftp://eth.llamarpc.com', { allowPrivateForkUrls: true })).toThrow(/http or https/)
		expect(() => validateForkUrl('https://u:p@eth.llamarpc.com', { allowPrivateForkUrls: true })).toThrow(/credentials/)
		expect(() => validateForkUrl('https://eth.llamarpc.com/#frag', { allowPrivateForkUrls: true })).toThrow(/fragments/)
		expect(() => validateForkUrl('http://[::ffff:169.254.169.254]', { allowPrivateForkUrls: true })).toThrow(/metadata/)
		expect(() => validateForkUrl('http://[64:ff9b::169.254.169.254]', { allowPrivateForkUrls: true })).toThrow(
			/metadata/,
		)
		expect(() => validateForkUrl('http://[64:ff9b::]', { allowPrivateForkUrls: false })).toThrow(/blocked/)
		expect(() => validateForkUrl('http://[64:ff9b::1]', { allowPrivateForkUrls: false })).toThrow(/blocked/)
		expect(() => validateForkUrl('http://[::ffff:127.0.0.1]', { allowPrivateForkUrls: false })).toThrow(/blocked/)
		expect(() => validateForkUrl('http://100.64.0.1', { allowPrivateForkUrls: false })).toThrow(/blocked/)
		expect(() => validateForkUrl('http://[fc00::1]', { allowPrivateForkUrls: false })).toThrow(/blocked/)
		expect(() => validateForkUrl('http://[2001:4860:4860::8888]', { allowPrivateForkUrls: false })).not.toThrow()
		expect(() => validateForkUrl('https://eth.llamarpc.com', { allowPrivateForkUrls: false })).not.toThrow()
	})
})
