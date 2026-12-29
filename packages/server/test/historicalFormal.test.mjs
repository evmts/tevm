import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { restoreInvalidRequests } from '../../node/src/createNativeBackend.js'
import { guardNulBytes } from '../../node/src/guardNulBytes.js'

test('Lean runtime model: kernel checks twelve proofs and production matches 689 emitted decisions', {
	timeout: 30000,
}, () => {
	const model = fileURLToPath(new URL('./formal/Runtime.lean', import.meta.url))
	const output = execFileSync(process.env.LEAN ?? 'lean', ['--run', model], { encoding: 'utf8', timeout: 25000 })
	const axioms = output.split('\n').filter((line) => line.startsWith("'RuntimeHistory."))
	assert.equal(axioms.length, 12)
	for (const line of axioms) {
		const names =
			line
				.match(/\[([^\]]*)\]/)?.[1]
				?.split(',')
				.map((name) => name.trim()) ?? []
		for (const name of names) assert.ok(['propext', 'Quot.sound', 'Classical.choice'].includes(name), line)
	}
	let vectors = 0
	for (const line of output.split('\n')) {
		const [kind, a, b, count] = line.split(',')
		if (kind === 'repair') {
			const invalid = Number(a)
			const present = Number(b)
			const input = JSON.stringify([{ id: 1 }, ...Array(invalid).fill({})])
			const failure = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
			const raw = JSON.stringify([{ jsonrpc: '2.0', id: 1, result: null }, ...Array(present).fill(failure)])
			const actual = JSON.parse(restoreInvalidRequests(input, raw))
			assert.equal(actual.length, Number(count))
			assert.deepEqual(actual, [{ jsonrpc: '2.0', id: 1, result: null }, ...Array(invalid).fill(failure)])
			vectors++
		} else if (kind === 'nul') {
			let calls = 0
			const guarded = guardNulBytes(() => {
				calls++
				return 'unsafe'
			})
			const result = JSON.parse(guarded(`${'A'.repeat(Number(a))}\0B`))
			assert.equal(b, 'true')
			assert.equal(result.error.code, -32700)
			assert.equal(calls, 0)
			vectors++
		}
	}
	assert.equal(vectors, 689)
})

test('runtime trace receipts: each historical revision names existing executable suites and audited model declarations', async () => {
	const { readFile } = await import('node:fs/promises')
	const manifest = JSON.parse(await readFile(new URL('./runtime-history.json', import.meta.url), 'utf8'))
	const model = await readFile(new URL('./formal/Runtime.lean', import.meta.url), 'utf8')
	assert.match(manifest.baseline, /^[a-f0-9]{40}$/)
	assert.equal(new Set(manifest.families.map((family) => family.revision)).size, 6)
	for (const family of manifest.families) {
		assert.match(family.revision, /^[a-f0-9]{40}$/)
		assert.ok(family.gaps.length > 0)
		for (const path of family.tests) {
			const source = await readFile(new URL(path, import.meta.url), 'utf8')
			assert.match(source, /test\(/)
			assert.match(source, /assert\./)
		}
		for (const theorem of family.theorems) {
			assert.ok(model.includes(`theorem ${theorem}`), theorem)
			assert.ok(model.includes(`#print axioms RuntimeHistory.${theorem}`), theorem)
		}
	}
	const precisionModel = await readFile(new URL(manifest.precision.model, import.meta.url), 'utf8')
	for (const theorem of manifest.precision.theorems) {
		assert.ok(precisionModel.includes(`theorem ${theorem}`), theorem)
		assert.ok(precisionModel.includes(`#print axioms PrecisionHistory.${theorem}`), theorem)
	}
	for (const path of [...manifest.precision.tests, ...manifest.observation.tests]) {
		const source = await readFile(new URL(path, import.meta.url), 'utf8')
		assert.match(source, /test\(/)
		assert.match(source, /assert\./)
	}
})
