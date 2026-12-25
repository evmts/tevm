import { encodeDeployData, getAddress, sha256, stringToBytes } from 'viem'
import { applyBatches, encodePatches } from './applyPatches.mjs'
import { constructAt } from './constructAt.mjs'
import { SystemError } from './SystemError.mjs'

/** Key-sorted JSON, so equal images have equal digests. */
const canonical = (value) =>
	JSON.stringify(value, (_, v) =>
		v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
	)
export const digestOf = ({ digest: _, ...body }) => sha256(stringToBytes(canonical(body)))

const merge = (accounts, patches) => {
	for (const [address, patch] of Object.entries(patches)) {
		const account = (accounts[address] ??= {})
		const storage = { ...account.storage, ...patch.storage }
		for (const [slot, value] of Object.entries(storage)) if (BigInt(value) === 0n) delete storage[slot]
		Object.assign(account, patch, { storage })
	}
}

/**
 * Compile a set of fixed-address contracts into one portable, content-addressed state image.
 *
 * Every constructor runs once, in a disposable node. Construction order is discovered: a constructor that
 * calls a system contract that does not exist yet is retried after that contract. Constructors whose result
 * would differ from a real deployment, or from one machine to the next, are refused and not baked in.
 * @param {{chainId: number, deployer: string, contracts: Record<string, {address: string, abi: any, bytecode: string, args?: unknown[], value?: bigint}>}} system
 * @param {() => {request: Function, rpc: Function, close: Function}} createEngine Creates an empty node for `chainId`.
 */
export const compileSystem = async ({ chainId, deployer, contracts }, createEngine) => {
	const pending = new Map()
	for (const [name, { address, abi, bytecode, args = [], value }] of Object.entries(contracts)) {
		const key = getAddress(address).toLowerCase()
		if (pending.has(key)) throw new SystemError('DUPLICATE_ADDRESS', `${pending.get(key).name} and ${name} share ${address}`)
		if (!/^0x(?:[0-9a-f]{2})+$/i.test(bytecode)) throw new SystemError('BAD_BYTECODE', `${name} has missing or unlinked creation code`)
		pending.set(key, { name, address, value, initcode: encodeDeployData({ abi, bytecode, args }) })
	}
	const names = Object.fromEntries(Object.entries(contracts).map(([name, { address }]) => [name, getAddress(address)]))
	const engine = createEngine()
	const accounts = {}
	const order = []
	let bound = false
	try {
		while (pending.size > 0) {
			const blocked = []
			const before = pending.size
			for (const [key, item] of [...pending]) {
				const { patches, reverted, report } = await constructAt(engine.request, { ...item, from: deployer })
				if (report.touched.has(key))
					throw new SystemError('SELF_OBSERVED', `${item.name}'s constructor calls itself or reads its own code, so it cannot be reproduced at a fixed address`)
				const missing = [...report.touched].filter((address) => address !== key && pending.has(address))
				if (missing.length > 0) {
					blocked.push(`${item.name} needs ${missing.map((address) => pending.get(address).name).join(', ')}`)
					continue
				}
				if (reverted)
					throw new SystemError('CONSTRUCTOR_REVERTED', `${item.name}'s constructor reverted with ${reverted.data ?? 'no data'}`, { cause: reverted })
				if (report.selfdestruct) throw new SystemError('SELFDESTRUCT', `${item.name}'s constructor executes SELFDESTRUCT`)
				if (report.environment.length > 0)
					throw new SystemError('ENVIRONMENT_READ', `${item.name}'s constructor reads ${report.environment.join(', ')}, so its result depends on when it runs`)
				bound ||= report.chainId
				await applyBatches(engine, encodePatches(patches))
				merge(accounts, patches)
				pending.delete(key)
				order.push(item.name)
			}
			if (pending.size === before) throw new SystemError('CYCLE', `Constructors wait on each other: ${blocked.join('; ')}`)
		}
	} finally {
		await engine.close()
	}
	const body = { format: 1, chainId: bound ? chainId : null, contracts: names, order, accounts }
	return { ...body, digest: digestOf(body) }
}
