/**
 * Time from "no node" to "node holds the whole system", per fresh node, on identical inputs.
 * Arms are interleaved in rotating order. Each install is checked by a real deposit outside the timer.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { encodeDeployData } from 'viem'
import { compileFixtures } from './fixtures/compile.mjs'
import { CHAIN_ID, DEPLOY_ORDER, DEPLOYER, fixtureSystem, rollupAddress, USER } from './fixtures/system.mjs'
import { compileSystem } from './src/compileSystem.mjs'
import { installPredeploy } from './src/installPredeploy.mjs'
import { loadOriginal } from './src/loadOriginal.mjs'
import { prepareImage } from './src/prepareImage.mjs'

const RUNS = Number(process.env.RUNS ?? 40)
const artifacts = compileFixtures()
const { createMemoryClient, createContract, definePredeploy } = await loadOriginal()
const wasmBytes = readFileSync(join(dirname(createRequire(import.meta.url).resolve('@evmts/zevm/package.json')), 'src/zevm.wasm'))
const wasm = await WebAssembly.compile(wasmBytes)
const engineOf = (c) => c.transport.tevm
const rpc = (c, method, ...params) => engineOf(c).request({ method, params })

/** `copies` independent copies of the six-contract system, optionally with an expensive constructor. */
const makeCase = (copies, rounds) => {
	const contracts = {}
	const ordered = []
	const bridges = []
	for (let k = 0; k < copies; k++) {
		const s = fixtureSystem(artifacts, (i) => rollupAddress(k * 8 + i)).contracts
		for (const name of DEPLOY_ORDER) ordered.push([`${name}${k}`, s[name]])
		for (const [name, c] of Object.entries(s)) contracts[`${name}${k}`] = c
		bridges.push(s.Bridge.address)
	}
	if (rounds) {
		const heavy = { address: rollupAddress(4000), ...artifacts.Heavy, args: [BigInt(rounds)] }
		contracts.Heavy = heavy
		ordered.push(['Heavy', heavy])
	}
	return { system: { chainId: CHAIN_ID, deployer: DEPLOYER, contracts }, ordered, bridge: bridges.at(-1) }
}
const works = async (c, bridge) => {
	const hash = await rpc(c, 'eth_sendTransaction', { from: USER, to: bridge, data: '0xd0e30db0', value: '0x2710', gas: '0x7a120' })
	return (await rpc(c, 'eth_getTransactionReceipt', hash)).status === '0x1'
}
const quantile = (v, q) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))]
const ms = (n) => Number(n.toFixed(3))

console.log(JSON.stringify({ node: process.version, runs: RUNS }))
const results = { push: (r) => console.log([r.case, r.backend, r.arm, r.p50_ms, r.p95_ms, r.deposits_ok].join(' | ')) }
for (const [label, copies, rounds] of [['6 contracts', 1, 0], ['24 contracts', 4, 0], ['96 contracts', 16, 0], ['6 + heavy constructor', 1, 1_000]]) {
	for (const [backend, options] of [['native', {}], ['wasm', { wasm }]]) {
		const runs = backend === 'wasm' ? Math.ceil(RUNS / 2) : RUNS
		const { system, ordered, bridge } = makeCase(copies, rounds)
		const create = () => createMemoryClient({ chainId: CHAIN_ID, ...options })
		const compile = async () => compileSystem(system, () => engineOf(create()))
		const compileTimes = []
		let image
		for (let i = 0; i < 3; i++) {
			const start = performance.now()
			image = await compile()
			compileTimes.push(performance.now() - start)
		}
		const text = JSON.stringify(image)
		const parseStart = performance.now()
		const install = prepareImage(JSON.parse(text))
		const prepare = performance.now() - parseStart

		const today = async (c) => {
			for (const [name, { address, abi, bytecode, deployedBytecode }] of ordered) {
				const { contract } = definePredeploy(createContract({ name, abi, bytecode, deployedBytecode, address }))
				await c.tevmSetAccount({ address: contract.address, deployedBytecode: contract.deployedBytecode })
			}
		}
		const improved = async (c) => {
			for (const [, { address, abi, bytecode, args }] of ordered)
				await installPredeploy(engineOf(c), { address, from: DEPLOYER, initcode: encodeDeployData({ abi, bytecode, args }) })
		}
		// Existing API that already moves whole states. It replaces every account in the node.
		const donor = create()
		await install(engineOf(donor))
		const state = await donor.tevmDumpState()
		await donor.tevmClose()
		// Strongest reuse available to the improved stack: one node, rolled back between tests.
		const shared = create()
		await improved(shared)
		let mark = await rpc(shared, 'evm_snapshot')

		const arms = {
			'empty node': async () => { const c = create(); await engineOf(c).ready(); return c },
			today: async () => { const c = create(); await today(c); return c },
			'improved stack': async () => { const c = create(); await improved(c); return c },
			'improved + rollback': async () => { await rpc(shared, 'evm_revert', mark); mark = await rpc(shared, 'evm_snapshot'); return shared },
			'existing loadState': async () => { const c = create(); await c.tevmLoadState(state); return c },
			image: async () => { const c = create(); await install(engineOf(c)); return c },
		}
		const names = Object.keys(arms)
		const times = Object.fromEntries(names.map((n) => [n, []]))
		const good = Object.fromEntries(names.map((n) => [n, 0]))
		for (let i = -5; i < runs; i++) {
			for (let j = 0; j < names.length; j++) {
				const name = names[(j + i + 5) % names.length]
				const start = performance.now()
				const c = await arms[name]()
				const elapsed = performance.now() - start
				if (i >= 0) {
					times[name].push(elapsed)
					if (name !== 'empty node' && (await works(c, bridge))) good[name]++
				}
				if (c !== shared) await c.tevmClose()
			}
		}
		await shared.tevmClose()
		for (const name of names)
			results.push({ case: label, backend, arm: name, p50_ms: ms(quantile(times[name], 0.5)), p95_ms: ms(quantile(times[name], 0.95)), deposits_ok: name === 'empty node' ? '-' : `${good[name]}/${runs}` })
		results.push({ case: label, backend, arm: '(one-time compile)', p50_ms: ms(quantile(compileTimes, 0.5)), p95_ms: ms(Math.max(...compileTimes)), deposits_ok: '-' })
		results.push({ case: label, backend, arm: `(one-time parse+check, ${text.length} B)`, p50_ms: ms(prepare), p95_ms: ms(prepare), deposits_ok: '-' })
	}
}
