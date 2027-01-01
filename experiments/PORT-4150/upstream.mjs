// Deterministic local upstream chains. Runs in its own process because native forks block the event loop.
import { createServer } from 'node:http'
import { createZevmEngine } from '../../packages/node/src/index.js'
import { FEATURES, PROBE } from './probe.mjs'

/** Path -> chain. `next` is the hardfork from block `activation` on, for a chain that upgrades. */
export const CHAINS = {
	spuriousDragon: { chainId: 910001, hardfork: 'spuriousDragon' },
	byzantium: { chainId: 910002, hardfork: 'byzantium' },
	istanbul: { chainId: 910003, hardfork: 'istanbul' },
	berlin: { chainId: 910004, hardfork: 'berlin' },
	london: { chainId: 910005, hardfork: 'london' },
	shanghai: { chainId: 910006, hardfork: 'shanghai' },
	cancun: { chainId: 910007, hardfork: 'cancun' },
	prague: { chainId: 910008, hardfork: 'prague' },
	osaka: { chainId: 910009, hardfork: 'osaka' },
	amsterdam: { chainId: 910010, hardfork: 'amsterdam' },
	// No override: the engine applies its built-in mainnet schedule.
	mainnet: { chainId: 1, hardfork: undefined, active: 'osaka' },
	upgraded: { chainId: 910011, hardfork: 'cancun', next: 'osaka', activation: 5 },
}

if (process.argv[1] === import.meta.filename) {
	/** @type {Record<string, any>} */
	const engines = {}
	const start = async (/** @type {number} */ chainId, /** @type {string | undefined} */ hardfork) => {
		const engine = createZevmEngine({ chainId, ...(hardfork === undefined ? {} : { hardfork }) })
		// Head block 10 with a present-day timestamp, so timestamp schedules see a live chain.
		await engine.request({ method: 'evm_setNextBlockTimestamp', params: [1_790_000_000] })
		await engine.request({ method: 'anvil_mine', params: ['0xa'] })
		return engine
	}
	for (const [name, chain] of Object.entries(CHAINS)) {
		engines[name] = await start(chain.chainId, chain.hardfork)
		if ('next' in chain) engines[`${name}:next`] = await start(chain.chainId, chain.next)
	}
	const word = (/** @type {(name: string) => boolean} */ has, controls = '10') =>
		`0x54524c31${BigInt(`0b${controls}${FEATURES.map(({ name }) => (has(name) ? 1 : 0)).join('')}`)
			.toString(16)
			.padStart(56, '0')}`
	const late = ['CLZ', 'SLOTNUM', 'bls12-g1add']
	/** Faulty or synthetic answers to the probe; everything else is served by the Osaka or Cancun chain. */
	const FAULTS = /** @type {Record<string, any>} */ ({
		unsupported: { error: { code: -32601, message: 'method not supported' } },
		empty: { result: '0x' },
		truncated: { result: '0x54524c31' },
		allOnes: { result: word(() => true, '11') },
		allZero: { result: word(() => false, '00') },
		// A rollup that adds P-256 verification to Cancun rules (RIP-7212).
		rip7212: { result: word((name) => !late.includes(name)) },
	})
	const counts = /** @type {Record<string, number>} */ ({})
	const server = createServer((req, res) => {
		let body = ''
		req.on('data', (chunk) => (body += chunk))
		req.on('end', async () => {
			const [, name = '', delay = '0'] = (req.url ?? '').split('/')
			if (name === 'counts') return res.end(JSON.stringify(counts))
			counts[name] = (counts[name] ?? 0) + 1
			if (name === 'hang') return
			if (Number(delay)) await new Promise((resolve) => setTimeout(resolve, Number(delay)))
			if (name === 'http500') return res.writeHead(500).end()
			res.setHeader('content-type', 'application/json')
			const call = JSON.parse(body)
			const fault = FAULTS[name]
			if (fault && call.method === 'eth_call' && call.params[0].data === PROBE)
				return res.end(JSON.stringify({ jsonrpc: '2.0', id: call.id, ...fault }))
			const chain = /** @type {any} */ (CHAINS)[name]
			let engine = engines[name] ?? engines.cancun
			if (chain?.next) {
				const tag = call.params?.find(
					(/** @type {unknown} */ p) => typeof p === 'string' && /^(latest|0x[0-9a-f]{1,8})$/.test(p),
				)
				if (tag === undefined || tag === 'latest' || Number(tag) >= chain.activation) engine = engines[`${name}:next`]
			}
			res.end(await engine.rpc(body))
		})
	})
	server.listen(0, '127.0.0.1', () => {
		console.log(/** @type {import('node:net').AddressInfo} */ (server.address()).port)
	})
}
