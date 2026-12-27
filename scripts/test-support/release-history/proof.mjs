import './no-typescript.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { planPublishLayers } = await import('../../prepare-changeset-publish.mjs')
const model = readFileSync(new URL('./ReleaseInvariants.lean', import.meta.url), 'utf8')
const names = [...model.matchAll(/^theorem (\w+)/gm)].map(([, name]) => `ReleaseHistory.${name}`)
assert.ok(names.length >= 8)
const obligations = new Set()
const edges = []
for (let i = 0; i < 4; i++) {
	for (let j = 0; j < 4; j++) if (i !== j) edges.push([i, j])
}
const fields = ['dependencies', 'peerDependencies', 'optionalDependencies']
let acyclic = 0
for (let mask = 0; mask < 4096; mask++) {
	const entries = Array.from({ length: 4 }, (_, i) => ({ pkg: { name: String(i) } }))
	const active = edges.filter((_, bit) => mask & (1 << bit))
	for (const [i, j] of active) (entries[i].pkg[fields[(i + j) % 3]] ??= {})[j] = '*'
	let layers
	try {
		layers = planPublishLayers(entries)
	} catch (err) {
		assert.match(err.message, /dependency cycle/)
		continue
	}
	acyclic++
	const ranks = new Map(layers.flatMap((layer, k) => layer.map(({ pkg }) => [pkg.name, k])))
	assert.equal(ranks.size, 4)
	for (const [i, j] of active) {
		const a = ranks.get(String(i))
		const b = ranks.get(String(j))
		// Project each actual edge onto vertices 0 and 1, deduplicating equal rank pairs.
		obligations.add(
			`example : ReleaseHistory.ordered (fun n => if n = 0 then ${a} else ${b}) 0 1 := by unfold ReleaseHistory.ordered; decide`,
		)
	}
}
assert.equal(acyclic, 543)
assert.equal(obligations.size, 6)
const dir = mkdtempSync(join(tmpdir(), 'tevm-release-proof-'))
try {
	const file = join(dir, 'ReleaseCheck.lean')
	writeFileSync(file, [model, ...obligations, ...names.map((name) => `#print axioms ${name}`), ''].join('\n'))
	const output = execFileSync('lean', ['-R', dir, '-DwarningAsError=true', file], { encoding: 'utf8', timeout: 60000 })
	const reports = output.trim().split('\n')
	assert.equal(reports.length, names.length)
	for (const [i, report] of reports.entries()) {
		assert.ok(report.startsWith(`'${names[i]}' `), report)
		if (report.endsWith('does not depend on any axioms')) continue
		const axioms = report.match(/depends on axioms: \[(.*)\]$/)?.[1]?.split(', ')
		assert.ok(
			axioms?.every((name) => ['propext', 'Classical.choice', 'Quot.sound'].includes(name)),
			report,
		)
	}
	console.log(output)
	console.log(`Checked ${obligations.size} observed rank pairs from ${acyclic} acyclic production plans`)
} finally {
	rmSync(dir, { recursive: true, force: true })
}
