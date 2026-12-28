import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Validate the whole configuration before loading native packages or opening engines. */
export const parseOptions = (args) => {
	const quick = args.includes('--quick')
	const options = { rounds: quick ? 6 : 40, coldRounds: quick ? 3 : 15, ops: quick ? 20 : 200 }
	const fields = new Map([
		['--rounds', 'rounds'],
		['--cold-rounds', 'coldRounds'],
		['--ops', 'ops'],
	])
	for (let i = 0; i < args.length; i++) {
		const flag = args[i]
		if (flag === '--quick') continue
		const value = args[++i]
		if (flag === '--json') {
			if (!value || value.startsWith('--')) throw new Error('--json requires a file')
			options.jsonFile = value
			continue
		}
		const field = fields.get(flag)
		if (!field) throw new Error(`Unknown benchmark option ${flag}`)
		const minimum = field === 'ops' ? 1 : 0
		if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum) {
			throw new RangeError(`${flag} requires a safe integer >= ${minimum}`)
		}
		options[field] = Number(value)
	}
	if (!options.rounds && !options.coldRounds) throw new RangeError('At least one measured round is required')
	return options
}

/** Preserve every read in request order for the same post-timing digest as the write workloads. */
export const readWorkloads = (sender, contract, slot) => ({
	eth_getBalance: async ({ request }, _round, ops) => {
		const results = []
		for (let i = 0; i < ops; i++) results.push(await request({ method: 'eth_getBalance', params: [sender, 'latest'] }))
		return results
	},
	eth_call_sload: async ({ request }, _round, ops) => {
		const results = []
		for (let i = 0; i < ops; i++) {
			results.push(await request({ method: 'eth_call', params: [{ to: contract, data: slot }, 'latest'] }))
		}
		return results
	},
})

/** Compare one round's digests against the first execution path. */
export const checkParity = (parity, paths, mode, workload, round, results) => {
	parity.checks++
	const reference = results[paths[0]]
	for (const path of paths) {
		if (results[path] !== reference) {
			parity.mismatches.push(`${mode} ${workload} round ${round}: ${path}=${results[path]} ${paths[0]}=${reference}`)
		}
	}
}

/** Write the standalone CLI report, including on a clean checkout. */
export const writeReport = (file, report) => {
	mkdirSync(dirname(file), { recursive: true })
	writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`)
}
