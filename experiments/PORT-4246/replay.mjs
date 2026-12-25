#!/usr/bin/env node
// Replays real commits: index the parent, plan the commit's own diff, compare suite counts with the package graph.
// usage: node replay.mjs <git checkout with history> <typescript> <work dir> <commits>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { encode } from './build-index.mjs'
import { buildGraph } from './graph.mjs'
import { decode, dependents, plan } from './plan.mjs'

const [repo, typescript, work, limit] = process.argv.slice(2)
const git = (...args) =>
	execFileSync('git', ['-C', repo, ...args], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
const dirs = ['packages', 'extensions', 'cli', 'tevm']
const commits = git('log', '--no-merges', '--format=%H', `-${limit}`, 'HEAD', '--', ...dirs)
	.toString()
	.trim()
	.split('\n')
const rows = []
for (const commit of commits) {
	const root = join(work, commit.slice(0, 10))
	if (!existsSync(root)) {
		mkdirSync(root, { recursive: true })
		execFileSync('tar', ['x', '-C', root], { input: git('archive', `${commit}^`, ...dirs) })
	}
	const g = decode(encode(buildGraph(root, typescript), { commit, protectedPaths: [], hermeticExcludes: [] }))
	const p = plan(g, git('diff', '--no-ext-diff', `${commit}^`, commit, '--', ...dirs).toString())
	const changed = new Set(
		p.changes
			.filter((c) => !/\.md$|\/docs\//.test(c))
			.map(g.packageOf)
			.filter((i) => i >= 0),
	)
	const affected = dependents(g, changed)
	const byPackage = [...g.files.values()].filter((f) => f.test && affected.has(g.packageOf(f.path))).length
	rows.push({
		commit: commit.slice(0, 10),
		files: p.changes.length,
		tests: p.totalTests,
		packageGraph: byPackage,
		symbolGraph: p.tests.filter((t) => g.files.has(t.path)).length,
		unwitnessed: p.unwitnessed.length,
		stale: p.notes.filter((n) => /base differs/.test(n.text)).length,
	})
}
console.table(rows)
const sum = (k) => rows.reduce((a, r) => a + r[k], 0)
const small = rows.filter((r) => r.files <= 20)
console.log(
	JSON.stringify({
		commits: rows.length,
		packageGraph: sum('packageGraph'),
		symbolGraph: sum('symbolGraph'),
		'commits with fewer files': rows.filter((r) => r.symbolGraph < r.packageGraph).length,
		'commits touching <=20 files': small.length,
		'their packageGraph': small.reduce((a, r) => a + r.packageGraph, 0),
		'their symbolGraph': small.reduce((a, r) => a + r.symbolGraph, 0),
	}),
)
