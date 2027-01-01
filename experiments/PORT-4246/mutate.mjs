#!/usr/bin/env node
// Ground truth: break one symbol at a time in an installed checkout, run every suite, record which test files notice.
// usage: node mutate.mjs <installed checkout> <index.json> <typescript> <vitest config> <out.jsonl> <seed> <count> <seconds> <baseline.json>
// Appends one line per mutant, so it can be stopped and resumed. The planner sees only the diff text.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { decode, plan } from './plan.mjs'

const [root, indexPath, typescript, config, out, seed, count, seconds, baselinePath] = process.argv.slice(2)
const ts = createRequire(import.meta.url)(typescript)
const g = decode(JSON.parse(readFileSync(indexPath, 'utf8')))
const deadline = Date.now() + Number(seconds) * 1000

let state = Number(seed) >>> 0
const random = () => {
	state = (state + 0x6d2b79f5) >>> 0
	let t = Math.imul(state ^ (state >>> 15), 1 | state)
	t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pool = g.names
	.map((name, node) => ({ name, node }))
	.filter(({ name, node }) => name && !g.fileOf[node].path.endsWith('.d.ts'))
for (let i = pool.length - 1; i > 0; i--) {
	const j = Math.floor(random() * (i + 1))
	;[pool[i], pool[j]] = [pool[j], pool[i]]
}

/** One textual edit inside the symbol: throw when it is called, or corrupt its first literal when it is data. */
const mutate = (path, text, decl) => {
	const source = ts.createSourceFile(
		path,
		text,
		ts.ScriptTarget.ESNext,
		true,
		path.endsWith('x') ? ts.ScriptKind.TSX : undefined,
	)
	const at = (pos) => source.getLineAndCharacterOfPosition(pos).line + 1
	const stmt = source.statements.find((s) => at(s.getStart(source)) === decl.start && at(s.end) === decl.end)
	let edit
	const find = (n, match) => {
		if (edit || ts.isTypeNode(n)) return
		edit = match(n)
		if (!edit) ts.forEachChild(n, (c) => find(c, match))
	}
	find(stmt, (n) => {
		if (!ts.isFunctionLike(n) || !n.body) return
		if (ts.isConstructorDeclaration(n)) return
		return ts.isBlock(n.body)
			? {
					kind: 'throw',
					pos: n.body.getStart(source) + 1,
					end: n.body.getStart(source) + 1,
					text: "throw new Error('mutant');",
				}
			: {
					kind: 'throw',
					pos: n.body.getStart(source),
					end: n.body.end,
					text: "(() => { throw new Error('mutant') })()",
				}
	})
	if (!edit)
		find(stmt, (n) => {
			if (ts.isNumericLiteral(n))
				return { kind: 'literal', pos: n.getStart(source), end: n.end, text: String(Number(n.text) + 1) }
			if (ts.isStringLiteral(n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n))
				return { kind: 'literal', pos: n.end - 1, end: n.end - 1, text: 'mutant' }
		})
	return edit && { kind: edit.kind, next: text.slice(0, edit.pos) + edit.text + text.slice(edit.end) }
}
const diffOf = (path, blob, before, after) => {
	const a = before.split('\n')
	const b = after.split('\n')
	let head = 0
	while (a[head] === b[head]) head++
	let tail = 0
	while (a.at(-1 - tail) === b.at(-1 - tail)) tail++
	const del = a.slice(head, a.length - tail)
	const ins = b.slice(head, b.length - tail)
	return `diff --git a/${path} b/${path}\nindex ${blob}..0000000 100644\n--- a/${path}\n+++ b/${path}\n@@ -${head + 1},${del.length} +${head + 1},${ins.length} @@\n${del.map((l) => `-${l}\n`).join('')}${ins.map((l) => `+${l}\n`).join('')}`
}
const results = (file) => {
	const cases = new Map()
	for (const suite of JSON.parse(readFileSync(file, 'utf8')).testResults) {
		const path = relative(root, suite.name)
		cases.set(path, new Set(suite.assertionResults.filter((t) => t.status === 'failed').map((t) => t.fullName)))
		if (suite.status === 'failed' && suite.assertionResults.length === 0) cases.get(path).add('<file failed to load>')
	}
	return cases
}

const baseline = results(baselinePath)
const done = new Map(
	existsSync(out)
		? readFileSync(out, 'utf8')
				.trim()
				.split('\n')
				.filter(Boolean)
				.map((l) => [JSON.parse(l).id, JSON.parse(l)])
		: [],
)
let used = 0
let reused = 0
for (const { name, node } of pool) {
	if (used >= Number(count) || Date.now() > deadline) break
	const { path, blob, decls } = g.fileOf[node]
	const id = `${path}#${name}`
	const file = join(root, path)
	const before = readFileSync(file, 'utf8')
	const mutant = mutate(
		path,
		before,
		decls.find((d) => d.node === node),
	)
	if (!mutant) continue
	used++
	const p = plan(g, diffOf(path, blob, before, mutant.next))
	const prediction = { tests: p.tests, loadOnly: p.loadOnly.map((t) => t.path) }
	if (done.has(id)) {
		// A resumed run also proves the stored predictions still come from this code and index.
		const { tests, loadOnly } = done.get(id)
		if (JSON.stringify({ tests, loadOnly }) !== JSON.stringify(prediction))
			throw new Error(`stale prediction for ${id}`)
		reused++
		continue
	}
	const report = `${out}.report.json`
	writeFileSync(report, '')
	const started = Date.now()
	try {
		writeFileSync(file, mutant.next)
		spawnSync('npx', ['vitest', 'run', '-c', config, '--reporter=json', `--outputFile=${report}`], {
			cwd: root,
			stdio: 'ignore',
			timeout: 240_000,
		})
	} finally {
		writeFileSync(file, before)
	}
	let killed = null
	try {
		killed = [...results(report)]
			.filter(([test, failed]) => [...failed].some((f) => !baseline.get(test)?.has(f)))
			.map(([test]) => test)
			.sort()
	} catch {}
	appendFileSync(
		out,
		`${JSON.stringify({ id, kind: mutant.kind, ms: Date.now() - started, killed, ...prediction, notes: p.notes.filter((n) => n.level === 'warning').length })}\n`,
	)
}
console.log(`${used} mutants considered, ${reused} stored predictions confirmed`)
