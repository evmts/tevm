#!/usr/bin/env node
// usage: node score.mjs <index.json> <mutants.jsonl>
// Compares three selectors against the test files that really failed.
import { readFileSync } from 'node:fs'
import { decode, dependents } from './plan.mjs'

const g = decode(JSON.parse(readFileSync(process.argv[2], 'utf8')))
const rows = readFileSync(process.argv[3], 'utf8')
	.trim()
	.split('\n')
	.map((l) => JSON.parse(l))
	.filter((r) => r.killed)
const tests = [...g.files.values()].filter((f) => f.test).map((f) => f.path)
const inPackages = (set) => tests.filter((t) => set.has(g.packageOf(t)))
const own = (r) => g.packageOf(r.id)
// Negative control: the candidate's answer for an unrelated mutant.
const rotated = rows.map((_, i) => rows[(i + Math.max(1, Math.floor(rows.length / 2))) % rows.length])
const selectors = {
	'portal today: package target from the list': (r) => inPackages(new Set([own(r)])),
	'current stack, improved: package graph': (r) => inPackages(dependents(g, [own(r)])),
	'candidate: symbol graph, direct': (r) => r.tests.map((t) => t.path),
	'candidate: symbol graph, direct + import-only': (r) => [...r.tests.map((t) => t.path), ...r.loadOnly],
	'control: candidate answer for another mutant': (_, i) => rotated[i].tests.map((t) => t.path),
}
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? null
const table = Object.entries(selectors).map(([name, select]) => {
	let caught = 0,
		failing = 0,
		chosen = 0,
		missedMutants = 0
	const sizes = []
	const misses = []
	rows.forEach((r, i) => {
		const picked = new Set(select(r, i))
		const missed = r.killed.filter((t) => !picked.has(t))
		caught += r.killed.length - missed.length
		failing += r.killed.length
		chosen += picked.size
		sizes.push(picked.size)
		if (missed.length > 0) {
			missedMutants++
			misses.push([r.id, missed])
		}
	})
	return {
		selector: name,
		recall: +(caught / failing).toFixed(4),
		precision: +(caught / chosen).toFixed(4),
		'mutants with a miss': missedMutants,
		'median files': median(sizes),
		'mean files': +(chosen / rows.length).toFixed(1),
		misses,
	}
})
console.table(table.map(({ misses, ...t }) => t))
const killed = rows.filter((r) => r.killed.length)
const first = killed.map((r) => r.tests.findIndex((t) => r.killed.includes(t.path)) + 1)
console.log(
	JSON.stringify({
		mutants: rows.length,
		detected: killed.length,
		testFiles: tests.length,
		'first failing file is ranked first': first.filter((n) => n === 1).length,
		'median rank': median(first),
		'reported unreachable': rows.filter((r) => !r.tests.length).length,
		'reported unreachable but detected': rows.filter((r) => !r.tests.length && r.killed.length).length,
	}),
)
for (const { selector, misses } of table.slice(2, 4))
	for (const [id, missed] of misses) console.log(`MISS [${selector}] ${id}: ${missed.join(' ')}`)
