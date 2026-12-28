import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function instrument(source, key, out) {
	const provider = key === 'legacy' ? 'memory.request.bind(memory)' : 'request'
	const search = key === 'legacy' ? 'custom(memory,' : 'custom({ request: request as EIP1193RequestFn },'
	if (!source.includes(search)) throw Error(`Cannot instrument ${key}`)
	return [
		'import { appendFileSync } from "node:fs"',
		'const measured = async (method,work) => {',
		'  const start=performance.now()',
		'  try {return await work()} finally {',
		'    const elapsed=performance.now()-start',
		`    appendFileSync(${JSON.stringify(join(out, 'methods.ndjson'))},JSON.stringify([method,elapsed])+"\\n")`,
		'  }',
		'}',
		source
			.replace('export const makeEvmClients =', 'const clients =')
			.replace(search, `custom({request:(arg)=>measured(arg.method,()=>(${provider})(arg))},`),
		'export const makeEvmClients = () => measured("createClient",clients)',
	].join('\n')
}
const read = (path) => readFileSync(path, 'utf8')
function top(map, n) {
	return Object.entries(map)
		.sort(([, a], [, b]) => b - a)
		.slice(0, n)
}
export function summarizeProfiles(out, key) {
	const calls = {}
	for (const line of read(join(out, 'methods.ndjson')).trim().split('\n')) {
		const [method, elapsed] = JSON.parse(line)
		;(calls[method] ??= []).push(elapsed)
	}
	const methods = Object.fromEntries(
		Object.entries(calls).map(([method, values]) => [
			method,
			{
				n: values.length,
				totalMs: Math.round(values.reduce((a, b) => a + b, 0)),
				maxMs: Math.round(Math.max(...values)),
			},
		]),
	)
	console.log('methods', JSON.stringify({ key, methods }))
	const totals = {},
		frames = {}
	const files = readdirSync(out).filter((name) => name.endsWith('.cpuprofile'))
	for (const file of files) {
		const profile = JSON.parse(read(join(out, file)))
		for (const {
			hitCount,
			callFrame: { url, functionName },
		} of profile.nodes) {
			if (!hitCount) continue
			const pkg = url
				.split('/node_modules/')
				.pop()
				?.match(/^(@[^/]+\/[^/]+|[^/]+)/)?.[1]
			const category = url.startsWith('node:')
				? 'Node'
				: !url
					? functionName
					: url.includes('node_modules/')
						? pkg
						: 'other'
			const fn = `${category === 'Node' ? url : category} ${functionName}`
			totals[category] = (totals[category] ?? 0) + hitCount
			frames[fn] = (frames[fn] ?? 0) + hitCount
		}
	}
	console.log(
		'samples',
		JSON.stringify({ key, profiles: files.length, totals: top(totals, 30), frames: top(frames, 30) }),
	)
}

// Capture in a separate untimed pass so writing the trace cannot inflate EDR's profile.
export function capture(source, out) {
	const marker = '  const context = await contextReady;'
	const dispatch = '    const response = await provider.handleRequest('
	assert(source.includes(marker) && source.includes(dispatch))
	const captured = source
		.replace(
			marker,
			`const tape = ${JSON.stringify(out)}+'/'+randomUUID()+'.chain'; appendFileSync(tape,'');\n${marker}`,
		)
		.replace(dispatch, `appendFileSync(tape, JSON.stringify({method,params})+'\\n');\n${dispatch}`)

	return ['import { randomUUID } from "node:crypto"', 'import { appendFileSync } from "node:fs"', captured].join('\n')
}
