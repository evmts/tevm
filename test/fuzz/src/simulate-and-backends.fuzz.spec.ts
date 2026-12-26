import { tevmSimulate } from '@tevm/actions'
import { createMemoryClient } from '@tevm/memory-client'
import { createLightClientBackend, createWasmBackend, createZevmEngine } from '@tevm/node'
import * as fc from 'fast-check'
import { type Address, type Hex, toHex } from 'viem'
import { describe, expect, it } from 'vitest'
import { addressArb, bytes32Arb, STORAGE_BOX_RUNTIME, u256Arb } from './arbitraries.js'
import { fcParams } from './config.js'

const REVERT_RUNTIME: Hex = '0x60006000fd'

describe('@tevm/actions tevmSimulate/snapshot isolation and @tevm/node WASM/disk option fuzzing', () => {
	it('fuzz: tevmSimulate with random stateOverrides (both V1 and snapshot-fallback paths) leaves chain state completely unchanged', async () => {
		const client = createMemoryClient()
		const accounts = await client.request({ method: 'eth_accounts' })
		const defaultSender = accounts[0] as Address

		// Wrapper client forcing the `simulateWithSnapshot` + `applyStateOverride` fallback path
		// by returning JSON-RPC -32601 for `eth_simulateV1`.
		const snapshotFallbackClient = {
			request: async (req: { method: string; params?: unknown[] }) => {
				if (req.method === 'eth_simulateV1') {
					throw Object.assign(new Error('Method not found'), { code: -32601 })
				}
				return client.request(req as never)
			},
		}

		try {
			await fc.assert(
				fc.asyncProperty(
					addressArb,
					addressArb,
					fc.bigInt({ min: 1n, max: 10n ** 22n }),
					bytes32Arb,
					bytes32Arb,
					fc.boolean(),
					fc.boolean(),
					async (target, customSender, overrideBalance, slot, slotValue, shouldRevert, useFallback) => {
						fc.pre(target.toLowerCase() !== customSender.toLowerCase())
						fc.pre(target.toLowerCase() !== defaultSender.toLowerCase())

						const blockBefore = await client.getBlockNumber()
						const balBefore = await client.getBalance({ address: target })
						const senderBalBefore = await client.getBalance({ address: customSender })
						const storageBefore = await client.getStorageAt({ address: target, slot })
						const codeBefore = await client.getCode({ address: target })

						const activeClient = useFallback ? snapshotFallbackClient : client
						const sim = await tevmSimulate(activeClient as never, {
							trace: false,
							stateOverride: {
								[customSender]: { balance: toHex(overrideBalance + 10n ** 19n) },
								[target]: {
									balance: toHex(overrideBalance),
									code: shouldRevert ? REVERT_RUNTIME : STORAGE_BOX_RUNTIME,
									stateDiff: { [slot]: slotValue },
								},
							},
							calls: [
								{
									from: customSender,
									to: target,
									data: '0x',
									value: 1n,
								},
							],
						})

						expect(sim.calls.length).toBe(1)
						expect(sim.success).toBe(!shouldRevert)
						if (!shouldRevert) {
							const expectedReturn =
								slot.toLowerCase() === toHex(0n, { size: 32 }) ? slotValue.toLowerCase() : toHex(0n, { size: 32 })
							expect(sim.calls[0]?.returnData.toLowerCase()).toBe(expectedReturn)
						}

						// Post-simulation invariant: ZERO residue left in live node state.
						expect(await client.getBlockNumber()).toBe(blockBefore)
						expect(await client.getBalance({ address: target })).toBe(balBefore)
						expect(await client.getBalance({ address: customSender })).toBe(senderBalBefore)
						expect(await client.getStorageAt({ address: target, slot })).toBe(storageBefore)
						expect(await client.getCode({ address: target })).toBe(codeBefore)
					},
				),
				fcParams('io', { numRuns: 30 }),
			)
		} finally {
			await client.tevmClose()
		}
	})

	it('fuzz: disk-only full-client options never combine with wasm:true and invalid chainIds are rejected', async () => {
		const diskOptionArb = fc.oneof(
			fc.record({ storageEngine: fc.constant('flat_lsm' as const) }),
			fc.record({ datadir: fc.stringMatching(/^\/tmp\/tevm-[a-z0-9]{1,8}$/) }),
			fc.record({ cacheMb: fc.integer({ min: 16, max: 4096 }) }),
			fc.record({ historyRetention: fc.integer({ min: 1, max: 100_000 }) }),
			fc.record({ era1Dir: fc.stringMatching(/^\/tmp\/era1-[a-z0-9]{1,8}$/) }),
			fc.record({ genesisAllocPath: fc.stringMatching(/^\/tmp\/alloc-[a-z0-9]{1,8}\.json$/) }),
			fc.record({ allowEngineMethods: fc.constant(true) }),
		)

		await fc.assert(
			fc.property(diskOptionArb, (diskOpts) => {
				expect(() => createZevmEngine({ ...diskOpts, wasm: true } as never)).toThrow()
			}),
			fcParams('pure', { numRuns: 150 }),
		)

		await fc.assert(
			fc.property(
				fc.oneof(fc.integer({ min: -100000, max: 0 }), fc.constant(Number.NaN), fc.constant(1.25)),
				(badChainId) => {
					expect(() => createZevmEngine({ chainId: badChainId })).toThrow()
				},
			),
			fcParams('pure', { numRuns: 100 }),
		)
	})

	it('fuzz: createWasmBackend and createLightClientBackend reject invalid option shapes with TypeError before loading WASM', async () => {
		const nonObjectArb = fc.oneof(
			fc.constant(null),
			fc.boolean(),
			fc.integer(),
			fc.string({ maxLength: 24 }),
			fc.array(fc.integer(), { maxLength: 3 }),
		)
		const badChainIdArb = fc.oneof(
			fc.integer({ min: -1000, max: 0 }),
			fc.constant(Number.NaN),
			fc.constant(Number.POSITIVE_INFINITY),
			fc.constant(1.5),
			fc.constant(Number.MAX_SAFE_INTEGER + 1),
			fc.string({ maxLength: 16 }),
		)
		const badWasmArb = fc.oneof(fc.constant(null), fc.integer(), fc.string(), fc.boolean(), fc.constant({}))
		const badFetchArb = fc.oneof(fc.constant(null), fc.integer(), fc.string(), fc.boolean(), fc.constant({}))

		await fc.assert(
			fc.asyncProperty(nonObjectArb, async (badOpt) => {
				await expect(createWasmBackend(badOpt as never)).rejects.toThrow(TypeError)
				await expect(createLightClientBackend(badOpt as never)).rejects.toThrow(TypeError)
			}),
			fcParams('pure', { numRuns: 80 }),
		)

		await fc.assert(
			fc.asyncProperty(badChainIdArb, async (chainId) => {
				await expect(createWasmBackend({ chainId } as never)).rejects.toThrow(TypeError)
			}),
			fcParams('pure', { numRuns: 80 }),
		)

		await fc.assert(
			fc.asyncProperty(badWasmArb, badFetchArb, async (wasm, fetchVal) => {
				await expect(createWasmBackend({ wasm } as never)).rejects.toThrow(TypeError)
				await expect(createWasmBackend({ fetch: fetchVal } as never)).rejects.toThrow(TypeError)
			}),
			fcParams('pure', { numRuns: 80 }),
		)

		await fc.assert(
			fc.asyncProperty(fc.oneof(fc.constant(null), fc.integer(), fc.string(), fc.constant({})), async (badAutoSync) => {
				await expect(
					createLightClientBackend({
						network: 'mainnet',
						consensusRpcUrl: 'https://beacon.example',
						executionRpcUrl: 'https://rpc.example',
						autoSync: badAutoSync,
					} as never),
				).rejects.toThrow(TypeError)
			}),
			fcParams('pure', { numRuns: 60 }),
		)

		// Exercise u256Arb invariants alongside option boundary checks.
		await fc.assert(
			fc.property(u256Arb, (v) => {
				expect(v >= 0n && v < 1n << 256n).toBe(true)
			}),
			fcParams('pure', { numRuns: 10 }),
		)
	})
})
