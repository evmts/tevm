// Symbol-level runtime reach graph of the TEVM workspace.
//
// Nodes: one per top-level statement that declares something, plus a "load" node per module
// (what executes merely because the module is imported) and one node per test file.
// Edge a -> b: "running a can run or read b".
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'

const TEST = /\.(spec|test)\.[cm]?[jt]sx?$/
const CODE = /\.[cm]?[jt]sx?$/
const SKIP = new Set(['node_modules', 'dist', 'types', 'docs', 'coverage', 'artifacts', '.git'])

export const gitBlob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')

const walk = (dir, out = []) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			if (!SKIP.has(entry.name)) walk(join(dir, entry.name), out)
		} else if (entry.isFile()) out.push(join(dir, entry.name))
	}
	return out
}

/** Published packages plus the CLI and extensions: everything that has a vitest suite behind a package test target. */
export const readPackages = (root) => {
	const dirs = ['packages', 'extensions'].flatMap((group) =>
		existsSync(join(root, group)) ? readdirSync(join(root, group)).map((name) => `${group}/${name}`) : [],
	)
	const manifests = [...dirs, 'cli', 'tevm']
		.filter((dir) => existsSync(join(root, dir, 'package.json')))
		.sort()
		.map((dir) => ({ dir, manifest: JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) }))
	const byName = new Map(manifests.map(({ manifest }, i) => [manifest.name, i]))
	return manifests.map(({ dir, manifest }) => {
		const targets = existsSync(join(root, dir, 'PACKAGE.ts')) ? readFileSync(join(root, dir, 'PACKAGE.ts'), 'utf8') : ''
		const scripts = manifest.scripts ?? {}
		const deps = new Set()
		for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])
			for (const name of Object.keys(manifest[key] ?? {})) if (byName.has(name)) deps.add(byName.get(name))
		const tsup = ['tsup.config.ts', 'tsup.config.js'].map((f) => join(root, dir, f)).find((f) => existsSync(f))
		const entry = tsup ? /src\/index\.\w+/.exec(readFileSync(tsup, 'utf8'))?.[0] : undefined
		return {
			dir,
			name: manifest.name,
			published: manifest.private !== true,
			deps: [...deps],
			scripts: ['build:dist', 'build:app', 'typecheck', 'lint:check'].filter((s) => s in scripts),
			label: /const test = /.test(targets) ? `//${dir}:test` : null,
			entry: [entry, 'src/index.js', 'src/index.ts'].find((e) => e && existsSync(join(root, dir, e))) ?? null,
		}
	})
}

export const buildGraph = (checkout, tsPath) => {
	const root = resolve(checkout)
	const ts = createRequire(import.meta.url)(tsPath)
	const packages = readPackages(root)
	const rel = (file) => relative(root, file).split(sep).join('/')
	const files = packages.flatMap((p) => (existsSync(join(root, p.dir, 'src')) ? walk(join(root, p.dir, 'src')) : []))
	const code = files.filter((f) => CODE.test(f))
	const paths = Object.fromEntries(packages.filter((p) => p.entry).map((p) => [p.name, [join(root, p.dir, p.entry)]]))
	const program = ts.createProgram(code, {
		allowJs: true,
		checkJs: false,
		noLib: true,
		noEmit: true,
		types: [],
		jsx: ts.JsxEmit.Preserve,
		target: ts.ScriptTarget.ESNext,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		allowImportingTsExtensions: true,
		resolveJsonModule: false,
		paths,
	})
	const checker = program.getTypeChecker()
	const host = ts.createCompilerHost({})

	const nodes = []
	const add = (node) => nodes.push({ out: new Set(), ...node }) - 1
	const byFile = new Map()
	for (const file of code) {
		const source = program.getSourceFile(file)
		const path = rel(file)
		if (TEST.test(file)) {
			byFile.set(file, { source, path, test: true, load: add({ kind: 'test', file: path, name: path }), decls: [] })
			continue
		}
		byFile.set(file, { source, path, test: false, load: add({ kind: 'load', file: path, name: '' }), decls: [] })
	}

	const isTypeOnly = (s) =>
		ts.isInterfaceDeclaration(s) ||
		ts.isTypeAliasDeclaration(s) ||
		(ts.isModuleDeclaration(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) ||
		(ts.isImportDeclaration(s) && s.importClause?.isTypeOnly) ||
		(ts.isExportDeclaration(s) && s.isTypeOnly)
	const isLink = (s) => ts.isImportDeclaration(s) || (ts.isExportDeclaration(s) && s.moduleSpecifier !== undefined)
	const names = (s) => {
		if (ts.isVariableStatement(s)) {
			const out = []
			const visit = (n) => {
				if (ts.isIdentifier(n)) out.push(n.text)
				else for (const e of n.elements) if (e.name) visit(e.name)
			}
			for (const d of s.declarationList.declarations) visit(d.name)
			return out
		}
		if (ts.isExportAssignment(s)) return ['default']
		return s.name ? [s.name.text] : ['default']
	}
	const lineOf = (source, pos) => source.getLineAndCharacterOfPosition(pos).line + 1

	// Pass 1: declare nodes with exact line ranges (code, and separately the leading comment block).
	for (const info of byFile.values()) {
		const { source } = info
		if (info.test) continue
		for (const s of source.statements) {
			const range = {
				doc: lineOf(source, ts.getLeadingCommentRanges(source.text, s.pos)?.[0]?.pos ?? s.getStart(source)),
				start: lineOf(source, s.getStart(source)),
				end: lineOf(source, s.end),
			}
			if (isTypeOnly(s)) info.decls.push({ ...range, stmt: s, node: -1 })
			else if (
				isLink(s) ||
				ts.isExpressionStatement(s) ||
				!(
					s.name ||
					ts.isVariableStatement(s) ||
					ts.isExportAssignment(s) ||
					ts.isFunctionDeclaration(s) ||
					ts.isClassDeclaration(s)
				)
			)
				info.decls.push({ ...range, stmt: s, node: info.load })
			else {
				const node = add({ kind: 'symbol', file: info.path, name: names(s).join(', '), names: names(s) })
				nodes[node].out.add(info.load)
				info.decls.push({ ...range, stmt: s, node })
			}
		}
	}

	const enclosing = (declaration) => {
		const info = byFile.get(declaration.getSourceFile().fileName)
		if (!info) return []
		if (info.test) return []
		if (ts.isSourceFile(declaration)) return wholeModule(info.source.fileName)
		const hit = info.decls.find((d) => declaration.pos >= d.stmt.pos && declaration.end <= d.stmt.end)
		return hit && hit.node >= 0 ? [hit.node] : []
	}
	// What a holder of the module object can touch: its own statements plus the origin of every export.
	const wholeModule = (file) => {
		const info = byFile.get(file)
		if (!info) return []
		const module = checker.getSymbolAtLocation(info.source)
		const origins = (module ? checker.getExportsOfModule(module) : []).flatMap((e) =>
			((e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e).declarations ?? [])
				.filter((d) => !ts.isSourceFile(d))
				.flatMap(enclosing),
		)
		return [info.load, ...info.decls.filter((d) => d.node >= 0).map((d) => d.node), ...origins]
	}
	const resolveModule = (specifier, from) => {
		const hit = ts.resolveModuleName(specifier, from, program.getCompilerOptions(), host).resolvedModule
			?.resolvedFileName
		return hit && byFile.has(hit) ? hit : undefined
	}
	const targetsOf = (identifier) => {
		let symbol = ts.isShorthandPropertyAssignment(identifier.parent)
			? checker.getShorthandAssignmentValueSymbol(identifier.parent)
			: checker.getSymbolAtLocation(identifier)
		if (!symbol) return []
		if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
		return (symbol.declarations ?? []).flatMap(enclosing)
	}
	// Collect every runtime reference under `root`. Paths in string literals count: tests fork, bundle and read them.
	const refs = (start, info, sink) => {
		const visit = (n) => {
			if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return
			if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return
			if (ts.isImportDeclaration(n) || (ts.isExportDeclaration(n) && n.moduleSpecifier)) return
			// `ns.member` needs only the member; a namespace used any other way needs the whole module.
			const member =
				ts.isIdentifier(n) &&
				ts.isPropertyAccessExpression(n.parent) &&
				n.parent.expression === n &&
				targetsOf(n.parent.name).length > 0
			const namespace = member && checker.getSymbolAtLocation(n)?.declarations?.some(ts.isNamespaceImport)
			if (ts.isIdentifier(n) && !namespace) for (const t of targetsOf(n)) sink(t)
			if (ts.isStringLiteralLike(n) && /^\.{1,2}\//.test(n.text)) {
				const target = resolve(dirname(info.source.fileName), n.text)
				const hit = byFile.has(target) ? target : resolveModule(n.text, info.source.fileName)
				if (hit) for (const t of wholeModule(hit)) sink(t)
			}
			if (
				ts.isCallExpression(n) &&
				n.expression.kind === ts.SyntaxKind.ImportKeyword &&
				n.arguments[0] &&
				ts.isStringLiteralLike(n.arguments[0])
			) {
				const hit = resolveModule(n.arguments[0].text, info.source.fileName)
				if (hit) for (const t of wholeModule(hit)) sink(t)
			}
			ts.forEachChild(n, visit)
		}
		visit(start)
	}
	const executes = (n) => {
		if (ts.isFunctionLike(n) || ts.isTypeNode(n)) return false
		if (ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isAwaitExpression(n) || ts.isTaggedTemplateExpression(n))
			return true
		return ts.forEachChild(n, (c) => executes(c) || undefined) ?? false
	}

	// Pass 2: edges.
	for (const info of byFile.values()) {
		const load = nodes[info.load]
		for (const s of info.source.statements) {
			if (!isLink(s) || isTypeOnly(s)) continue
			const hit = resolveModule(s.moduleSpecifier.text, info.source.fileName)
			if (hit) load.out.add(byFile.get(hit).load)
		}
		if (info.test) {
			refs(info.source, info, (t) => load.out.add(t))
			// A test that spawns a process can reach any code of its own package without a static reference.
			if (/['"](node:)?child_process['"]/.test(info.source.text)) {
				const own = packages.find((p) => info.path.startsWith(`${p.dir}/`))
				for (const other of byFile.values())
					if (!other.test && other.path.startsWith(`${own.dir}/`))
						for (const d of [{ node: other.load }, ...other.decls]) if (d.node >= 0) load.out.add(d.node)
			}
			continue
		}
		for (const { stmt, node } of info.decls) {
			if (node < 0 || isLink(stmt)) continue
			refs(stmt, info, (t) => t !== node && nodes[node].out.add(t))
			if (node === info.load) continue
			const eager = ts.isClassDeclaration(stmt)
				? stmt.heritageClauses !== undefined ||
					stmt.members.some(
						(m) =>
							ts.isClassStaticBlockDeclaration(m) ||
							(ts.isPropertyDeclaration(m) && m.modifiers?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword)),
					)
				: !ts.isFunctionDeclaration(stmt) && executes(stmt)
			if (eager) load.out.add(node)
		}
	}
	const blobs = new Map(code.map((f) => [rel(f), gitBlob(readFileSync(f))]))
	return {
		packages,
		nodes,
		blobs,
		files: [...byFile.values()].map(({ path, test, load, decls }) => ({
			path,
			test,
			load,
			decls: decls.map(({ doc, start, end, node }) => ({ doc, start, end, node })),
		})),
	}
}
