// Turns a diff (or paths, path#symbol, or bare symbol names) into the smallest proof plan.
// Pure and dependency free: the same file runs in the page and in Node.

export const decode = (index) => {
	const count = index.names.length
	const isLoad = new Uint8Array(count)
	const fileOf = new Array(count)
	const files = new Map()
	for (const [path, blob, load, flat] of index.files) {
		const test = /\.(spec|test)\.[cm]?[jt]sx?$/.test(path)
		const decls = []
		for (let i = 0; i < flat.length; i += 4)
			decls.push({
				doc: flat[i],
				start: flat[i] + flat[i + 1],
				end: flat[i] + flat[i + 1] + flat[i + 2],
				node: flat[i + 3],
			})
		const file = { path, blob, load, test, decls }
		files.set(path, file)
		if (!test) isLoad[load] = 1
		fileOf[load] = file
		for (const d of decls) if (d.node >= 0) fileOf[d.node] = file
	}
	const callers = Array.from({ length: count }, () => [])
	index.edges.forEach((deltas, from) => {
		let to = 0
		for (const d of deltas) callers[(to += d)].push(from)
	})
	const symbols = new Map()
	index.names.forEach((name, node) => {
		if (name) for (const n of name.split(', ')) symbols.set(n, [...(symbols.get(n) ?? []), node])
	})
	const packageOf = (path) => index.packages.findIndex((p) => path.startsWith(`${p.dir}/`))
	return { ...index, files, callers, isLoad, fileOf, symbols, packageOf }
}

const unquote = (path) => {
	if (!path.startsWith('"')) return path.replace(/\t.*$/, '')
	const bytes = []
	const body = path.slice(1, path.lastIndexOf('"'))
	for (let i = 0; i < body.length; i++) {
		if (body[i] !== '\\') bytes.push(...new TextEncoder().encode(body[i]))
		else if (/[0-7]/.test(body[i + 1])) {
			bytes.push(Number.parseInt(body.slice(i + 1, i + 4), 8))
			i += 3
		} else bytes.push({ t: 9, n: 10 }[body[++i]] ?? body.charCodeAt(i))
	}
	return new TextDecoder().decode(new Uint8Array(bytes))
}
const strip = (path) => (path === '/dev/null' ? null : path.replace(/^[abciow]\//, ''))

/** Hunk line counts drive the parse, so content that looks like a header ("--- x") is never misread. */
export const parseDiff = (text) => {
	const files = []
	let file = null
	let left = 0
	let right = 0
	let line = 0
	const open = () =>
		files.push((file = { old: null, path: null, blob: null, removed: [], inserted: [], seen: false })) && file
	for (const raw of text.split('\n')) {
		const s = raw.endsWith('\r') ? raw.slice(0, -1) : raw
		if (left > 0 || right > 0) {
			if (s[0] === '-') {
				file.removed.push(line++)
				left--
			} else if (s[0] === '+') {
				if (file.inserted.at(-1) !== line - 1) file.inserted.push(line - 1)
				right--
			} else if (s[0] !== '\\') {
				line++
				left--
				right--
			}
			continue
		}
		let m
		if ((m = /^diff --git (.+)$/.exec(s))) {
			open()
			const same = /^"?a\/(.+?)"? "?b\/\1"?$/.exec(m[1])
			if (same) file.old = file.path = same[1]
		} else if (!file && !s.startsWith('--- ')) continue
		else if ((m = /^index ([0-9a-f]+)\.\./.exec(s))) file.blob = m[1]
		else if ((m = /^rename from (.+)$/.exec(s))) file.old = unquote(m[1])
		else if ((m = /^rename to (.+)$/.exec(s))) file.path = unquote(m[1])
		else if (s.startsWith('new file mode')) file.created = true
		else if (s.startsWith('deleted file mode')) file.deleted = true
		else if (s.startsWith('--- ')) {
			if (!file || file.seen) open()
			file.seen = true
			file.old = strip(unquote(s.slice(4)))
			if (file.old === null) file.created = true
		} else if (s.startsWith('+++ ')) {
			file.path = strip(unquote(s.slice(4)))
			if (file.path === null) file.deleted = true
		} else if ((m = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(s))) {
			left = m[2] === undefined ? 1 : Number(m[2])
			right = m[3] === undefined ? 1 : Number(m[3])
			line = Number(m[1]) + (left === 0 ? 1 : 0)
		}
	}
	return files
		.map((f) => ({ ...f, path: f.path ?? f.old, truncated: f === file && (left > 0 || right > 0) }))
		.filter((f) => f.path)
}

const DOC = /(^|\/)(docs?|\.changeset)\/|\.mdx?$|(^|\/)LICENSE$/
const ROOT_CONFIG =
	/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|nx\.json|biome\.json|mise\.toml|\.nvmrc|preload\.ts|vitest\.(config|workspace)\.ts|configs\/.*|factory\/(scoped-shell|bench)\.ts)$/

/** Resolve one change to graph seeds. `binding` seeds alter what importers bind, so every importer is a direct witness. */
const seed = (g, change, out) => {
	const { path } = change
	const file = g.files.get(change.old ?? path) ?? g.files.get(path)
	const pkg = g.packageOf(path)
	const note = (level, text) => out.notes.push({ level, path, text })
	if (pkg >= 0 && !DOC.test(path)) out.changed.add(pkg)
	if (g.protectedPaths.some((p) => path === p || path.startsWith(`${p}/`)))
		note('approval', 'Protected path: only a maintainer may approve this change.')
	if (
		/\/generated\/|^docs\/node\/public\/llms\.txt$/.test(path) ||
		/^\.github\/(workflows\/(?!claude|factory-)|actions\/setup\/)/.test(path)
	)
		note('warning', 'Generated file: change its source and regenerate it instead of editing it.')
	if (DOC.test(path)) return
	if (!file) {
		if (/\.snap$/.test(path)) {
			const owner = path.replace(/__snapshots__\/(.+)\.snap$/, '$1')
			if (g.files.has(owner)) return void out.tests.set(g.files.get(owner).load, 0)
		}
		if (change.created && /\/src\/.*\.[cm]?[jt]sx?$/.test(path) && pkg >= 0) {
			if (/\.(spec|test)\./.test(path)) out.newTests.push(path)
			else note('info', 'New module: nothing on main reaches it yet, so only tests in your diff can.')
			return
		}
		if (ROOT_CONFIG.test(path)) {
			out.packages.add('*')
			note('warning', 'Repository-wide configuration: every package is affected.')
		} else if (pkg >= 0) {
			out.packages.add(pkg)
			note('info', 'Not a module in the graph: falling back to every test of this package and its dependents.')
		} else {
			out.outside.push(path)
			note('info', 'Outside the indexed packages: the factory gates decide this one.')
		}
		return
	}
	if (file.test) return void (change.deleted ? note('warning', 'Deletes a test file.') : out.tests.set(file.load, 0))
	const whole = () => {
		out.binding.add(file.load)
		for (const d of file.decls) if (d.node >= 0 && d.node !== file.load) out.symbols.add(d.node)
	}
	if (change.whole || change.deleted || (change.old && change.old !== path)) return whole()
	if (change.truncated) note('warning', 'The last hunk is cut off. Paste the whole diff.')
	if (change.blob === null || change.blob === undefined)
		note('warning', 'No blob id in this diff, so its line numbers cannot be checked against the index.')
	else {
		const n = Math.min(change.blob.length, file.blob.length)
		if (change.blob.slice(0, n) !== file.blob.slice(0, n)) {
			note('warning', 'Your base differs from the indexed commit for this file: treating the whole file as changed.')
			return whole()
		}
	}
	if (change.truncated || (change.removed.length === 0 && change.inserted.length === 0)) return whole()
	const hit = (d) => {
		if (d.node < 0) out.typesOnly.add(path)
		else if (d.node === file.load) whole()
		else out.symbols.add(d.node)
	}
	for (const line of change.removed)
		for (const d of file.decls)
			if (line >= d.start && line <= d.end) hit(d)
			else if (line >= d.doc && line < d.start) out.typesOnly.add(path)
	for (const after of change.inserted) {
		const inside = file.decls.filter((d) => after >= d.start && after < d.end)
		if (inside.length > 0) inside.forEach(hit)
		else if (file.decls.some((d) => after >= d.doc && after < d.start)) out.typesOnly.add(path)
		else if (!change.removed.includes(after)) out.loads.add(file.load)
	}
}

const reach = (g, seeds, throughLoads) => {
	const depth = new Map([...seeds].map((s) => [s, 0]))
	const queue = [...depth.keys()]
	for (let i = 0; i < queue.length; i++) {
		if (!throughLoads && g.isLoad[queue[i]]) continue
		for (const c of g.callers[queue[i]])
			if (!depth.has(c)) {
				depth.set(c, depth.get(queue[i]) + 1)
				queue.push(c)
			}
	}
	return depth
}

const closure = (start, next) => {
	const seen = new Set(start)
	for (const p of seen) for (const q of next(p)) seen.add(q)
	return seen
}
export const dependents = (g, start) =>
	closure(start, (p) => g.packages.flatMap((q, i) => (q.deps.includes(p) ? [i] : [])))

export const parseInput = (g, text) => {
	if (/^(diff --git |--- |@@ )/m.test(text)) return { changes: parseDiff(text), unknown: [] }
	const changes = []
	const unknown = []
	for (const raw of text.split('\n')) {
		const query = raw.trim().replace(/^\.\//, '')
		if (!query) continue
		const [path, symbol] = query.split('#')
		const nodes = (g.symbols.get(symbol ?? query) ?? []).filter(
			(n) => symbol === undefined || g.fileOf[n].path === path,
		)
		if (nodes.length > 0) changes.push(...nodes.map((node) => ({ path: g.fileOf[node].path, node })))
		else if (symbol === undefined && (g.files.has(query) || /^[^\s]*[/.][^\s]*$/.test(query)))
			changes.push({ path: query, whole: true })
		else unknown.push(query)
	}
	return { changes, unknown }
}

export const plan = (g, text) => {
	const { changes, unknown } = parseInput(g, text)
	const s = {
		symbols: new Set(),
		binding: new Set(),
		loads: new Set(),
		tests: new Map(),
		newTests: [],
		packages: new Set(),
		changed: new Set(),
		outside: [],
		typesOnly: new Set(),
		notes: [],
	}
	for (const change of changes) {
		if (change.node === undefined) seed(g, change, s)
		else {
			s.symbols.add(change.node)
			s.changed.add(g.packageOf(change.path))
		}
	}
	const allTests = [...g.files.values()].filter((f) => f.test)
	const everything = s.packages.has('*')
	const fallback = everything ? new Set(g.packages.keys()) : dependents(g, s.packages)
	const direct = new Map(s.tests)
	const closer = (node, depth) => direct.set(node, Math.min(depth, direct.get(node) ?? Infinity))
	for (const [n, d] of reach(g, s.symbols, false)) if (g.fileOf[n].test) closer(n, d)
	for (const [n, d] of reach(g, s.binding, true)) if (g.fileOf[n].test) closer(n, d)
	for (const f of allTests) if (fallback.has(g.packageOf(f.path))) closer(f.load, direct.get(f.load) ?? 99)
	const loadOnly = [...reach(g, [...s.symbols, ...s.loads], true)].filter(([n]) => g.fileOf[n].test && !direct.has(n))
	const describe = ([node, depth]) => ({ path: g.fileOf[node].path, depth })
	const order = (a, b) => a.depth - b.depth || (a.path < b.path ? -1 : 1)
	const tests = [...[...direct].map(describe), ...s.newTests.map((path) => ({ path, depth: 0 }))].sort(order)
	const unwitnessed = [...s.symbols].filter((n) => ![...reach(g, [n], false).keys()].some((t) => g.fileOf[t].test))
	const names = (set) => [...set].map((n) => ({ path: g.fileOf[n].path, name: g.names[n] || 'module' }))
	if (everything) for (const i of g.packages.keys()) s.changed.add(i)

	const touchesSource = changes.some(
		(c) => /^(packages|extensions|cli|tevm)\/.*\/?src\//.test(c.path) && !/\.(spec|test)\./.test(c.path),
	)
	const published = [...s.changed].filter((i) => g.packages[i].published)
	if (touchesSource && published.length > 0 && !changes.some((c) => /^\.changeset\/.+\.md$/.test(c.path)))
		s.notes.push({
			level: 'todo',
			path: '.changeset/',
			text: `Add a changeset if behavior changes for ${published.map((i) => g.packages[i].name).join(', ')}.`,
		})
	if (touchesSource && !changes.some((c) => /\.(spec|test)\./.test(c.path)))
		s.notes.push({ level: 'todo', path: '', text: 'No test file in this change. A bug fix needs a regression test.' })
	const smoke = loadOnly.map(describe).sort(order)
	return {
		empty: changes.length === 0,
		unknown,
		changes: changes.map((c) => c.path),
		symbols: names(s.symbols),
		typesOnly: [...s.typesOnly],
		tests,
		loadOnly: smoke,
		unwitnessed: names(unwitnessed),
		notes: s.notes,
		totalTests: allTests.length,
		commands: commands(g, s, tests, tests.length === 0 ? smoke.slice(0, 1) : []),
	}
}

const quote = (arg) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`)

const commands = (g, s, tests, smoke) => {
	const out = []
	const groups = new Map()
	for (const { path } of [...tests, ...smoke])
		groups.set(g.packageOf(path), [...(groups.get(g.packageOf(path)) ?? []), path])
	const upstream = closure([...groups.keys()], (p) => g.packages[p].deps)
	// Consumers load a package from dist. An app has no dist consumers, but its own tests run the built binary.
	const app = (p) => g.packages[p].scripts.includes('build:app')
	const imported = (p) => [...groups.keys()].some((q) => g.packages[q].deps.includes(p))
	const build = [...upstream].filter(
		(p) => app(p) || (g.packages[p].scripts.includes('build:dist') && (!groups.has(p) || imported(p))),
	)
	const targets = build.some(app) ? 'build:dist,build:app' : 'build:dist'
	const list = (set) =>
		[...set]
			.sort((a, b) => a - b)
			.map((p) => g.packages[p].name)
			.join(',')
	if (build.length > 0)
		out.push({
			why: 'Build the packages these tests import',
			run: `pnpm exec nx run-many --targets=${targets} --projects=${list(build)}`,
		})
	for (const [p, paths] of groups) {
		const { dir, name } = g.packages[p]
		out.push({
			why: `${smoke.length ? 'Load check' : `${paths.length} affected test ${paths.length === 1 ? 'file' : 'files'}`} in ${name}, nearest first`,
			run: `pnpm --dir ${dir} exec vitest run ${paths.map((t) => quote(t.slice(dir.length + 1))).join(' ')}`,
			...(g.hermeticExcludes.includes(name)
				? { warn: `//:mechanicalPrePush does not run ${name} tests. Run this yourself.` }
				: {}),
		})
	}
	const checked = [...dependents(g, s.changed)].filter((p) => g.packages[p].scripts.includes('typecheck'))
	if (s.changed.size > 0) {
		out.push({
			why: 'Typecheck what you changed and everything that depends on it',
			run: `pnpm exec nx run-many --target=typecheck --projects=${list(checked)}`,
		})
		out.push({
			why: 'Lint what you changed',
			run: `pnpm exec nx run-many --target=lint:check --projects=${list(s.changed)}`,
		})
	}
	if (s.changed.size > 0 || s.outside.length > 0)
		out.push({ why: 'Repository contract, before you open the pull request', run: 'pnpm factory:check' })
	return out
}
