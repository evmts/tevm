#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
	globSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
// The two release guards import each other. Neither calls the other while loading.
import { parseSemver, satisfiesRange } from '../prepare-changeset-publish.mjs'
import { releasedTogether } from './candidate-registry.mjs'
import { repositoryRoot } from './lib.mjs'

/** @typedef {{ dir: string, manifest: Record<string, any> }} SmokePackage */
/** @typedef {{ archive: string, manifest: Record<string, any>, integrity: string, size: number }} PackedArchive */

/** The only Yarn release the strict Plug'n'Play consumer may run. */
export const YARN_VERSION = '4.19.0'
/** File that lists the archives the pre-promotion gate tested. */
export const ARCHIVE_MANIFEST = 'manifest.json'
// Each of these is installed as a direct dependency and imported on its own.
const consumerRoots = ['tevm', '@tevm/memory-client', '@tevm/common']

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile()
const inside = (parent, child) => {
	const path = relative(parent, child)
	return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}
// Sibling ZEVM packages have their own release train and resolve from npm.
function isPublishable(root, pkg) {
	return !pkg.manifest.private && inside(realpathSync(root), realpathSync(pkg.dir))
}
const declaration = /\.d\.[cm]?ts$/
const emitted = /\.(?:[cm]?js|d\.[cm]?ts)$/
const env = { ...process.env, npm_config_ignore_scripts: 'true', npm_config_update_notifier: 'false' }
delete env.NODE_PATH
delete env.NODE_OPTIONS
delete env.ZEVM_NATIVE_PATH

function run(bin, args, cwd, check, runEnv = env) {
	try {
		return execFileSync(bin, args, {
			cwd,
			env: runEnv,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			timeout: 300_000,
		}).trim()
	} catch (error) {
		const output = [error.stdout?.trim(), error.stderr?.trim()].filter(Boolean).join('\n')
		throw new Error(`${check}: ${output || error.message}`)
	}
}

export function workspacePackages(root) {
	const entries = JSON.parse(
		run('pnpm', ['list', '-r', '--depth', '-1', '--json'], root, 'discover workspace packages'),
	)
	return entries
		.filter(({ path }) => realpathSync(root) !== realpathSync(path))
		.map(({ path }) => ({ dir: path, manifest: readJson(join(path, 'package.json')) }))
}

function* filesIn(dir, workspaceDirs) {
	for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
		const path = join(dir, item.name)
		if (item.isDirectory()) {
			if (item.name !== 'node_modules' && item.name !== '.git' && !workspaceDirs.has(path)) {
				yield* filesIn(path, workspaceDirs)
			}
		} else {
			yield path
		}
	}
}

function exportEntries(exports) {
	if (exports === undefined) return []
	if (exports && Object.keys(exports).some((key) => key.startsWith('.'))) return Object.entries(exports)
	return [['.', exports]]
}

function* exportLeaves(value, conditions = []) {
	if (typeof value === 'string') yield { target: value, conditions }
	else if (Array.isArray(value)) {
		for (const entry of value) yield* exportLeaves(entry, conditions)
	} else if (value !== null && typeof value === 'object') {
		for (const [key, entry] of Object.entries(value)) yield* exportLeaves(entry, [...conditions, key])
	} else if (value !== null) {
		yield { target: value, conditions }
	}
}

function validTarget(target) {
	return (
		typeof target === 'string' &&
		target.startsWith('./') &&
		!target
			.slice(2)
			.split('/')
			.some((part) => ['.', '..', 'node_modules'].includes(part)) &&
		!/[\\%]/.test(target)
	)
}

// Read the exported configuration without evaluating package build scripts.
function tsupEntries(config) {
	const source = ts.createSourceFile(config, readFileSync(config, 'utf8'), ts.ScriptTarget.Latest)
	const bindings = new Map()
	function entries(node, seen = new Set()) {
		if (!node || seen.has(node)) return
		seen.add(node)
		if (ts.isIdentifier(node)) return entries(bindings.get(node.text), seen)
		if (ts.isCallExpression(node)) return entries(node.arguments[0], seen)
		if (!ts.isObjectLiteralExpression(node)) return
		// Later properties (including spreads) override earlier ones.
		for (const item of [...node.properties].reverse()) {
			if (ts.isPropertyAssignment(item) && item.name.text === 'entry') {
				return ts.isArrayLiteralExpression(item.initializer)
					? item.initializer.elements.filter(ts.isStringLiteralLike).map((element) => element.text)
					: []
			}
			if (ts.isSpreadAssignment(item)) {
				const inherited = entries(item.expression, seen)
				if (inherited) return inherited
			}
		}
	}
	let exported
	for (const node of source.statements) {
		if (ts.isVariableStatement(node)) {
			for (const decl of node.declarationList.declarations) {
				if (ts.isIdentifier(decl.name)) bindings.set(decl.name.text, decl.initializer)
			}
		} else if (ts.isExportAssignment(node)) exported = node.expression
		else if (
			ts.isExpressionStatement(node) &&
			ts.isBinaryExpression(node.expression) &&
			node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
			node.expression.left.getText(source) === 'module.exports'
		) {
			exported = node.expression.right
		}
	}
	return entries(exported) ?? ['src/index.js']
}

// Map missing outputs back to the configured tsup entry or tsc source.
// An arbitrary file under dist/ or types/ is insufficient evidence.
function buildSource({ dir, manifest }, target) {
	const path = target.replace(/^\.\//, '')
	const stem = path.replace(/(?:\.d)?\.[cm]?js$|\.d\.[cm]?ts$/, '')
	if (stem === path) return
	const tsupExtensions =
		manifest.type === 'module' ? ['.js', '.cjs', '.d.ts', '.d.cts'] : ['.js', '.mjs', '.d.ts', '.d.mts']
	if (stem.startsWith('dist/') && tsupExtensions.includes(path.slice(stem.length))) {
		const name = stem.slice('dist/'.length)
		const config = globSync('tsup.config.{ts,js,mjs,cjs}', { cwd: dir })[0]
		if (config) {
			const entries = tsupEntries(join(dir, config))
			const source = entries.find(
				(file) =>
					file
						.replace(/^\.\//, '')
						.replace(/^src\//, '')
						.replace(/\.[^.]+$/, '') === name,
			)
			if (source && isFile(join(dir, source))) return join(dir, source)
		}
	}
	const config = ts.readConfigFile(join(dir, 'tsconfig.json'), ts.sys.readFile).config?.compilerOptions
	if (config?.outDir && stem.startsWith(`${config.outDir.replace(/^\.\//, '')}/`)) {
		if (declaration.test(path) && config.declaration === false && !config.composite) return
		const source = join(dir, config.rootDir ?? '.', stem.slice(config.outDir.replace(/^\.\//, '').length + 1))
		const suffix = path.slice(stem.length).replace(/^\.d/, '')
		const extensions = suffix.startsWith('.m')
			? ['.mts', '.mjs']
			: suffix.startsWith('.c')
				? ['.cts', '.cjs']
				: ['.ts', '.tsx', '.js', '.jsx']
		return extensions.map((ext) => source + ext).find(isFile)
	}
}

function isWasiBuildOutput(pkg, target, packagesByDir) {
	const parent = packagesByDir.get(dirname(dirname(pkg.dir)))?.manifest
	return (
		parent?.napi?.targets?.includes('wasm32-wasip1-threads') &&
		pkg.manifest.files?.includes(target.slice(2)) &&
		[`./${parent.napi.binaryName}.wasi.cjs`, `./${parent.napi.binaryName}.wasi-browser.js`].includes(target)
	)
}

/** Check a literal or wildcard export target for at least one regular file.
 * @param {string} dir
 * @param {string} target
 * @returns {boolean}
 */
export const hasExportFile = (dir, target) =>
	target.includes('*')
		? globSync(target, { cwd: dir }).some((path) => isFile(join(dir, path)))
		: isFile(join(dir, target))

function exportProblems(pkg, hasTarget) {
	return exportEntries(pkg.manifest.exports).flatMap(([key, value]) =>
		[...exportLeaves(value)].flatMap(({ target, conditions }) => {
			const label = `${pkg.manifest.name} exports ${key}${conditions.length ? ` (${conditions.join('/')})` : ''}`
			if (!validTarget(target)) return [`${label}: invalid target ${JSON.stringify(target)}`]
			return hasTarget(target) ? [] : [`${label}: missing target ${target}`]
		}),
	)
}

function entryProblems(pkg, hasTarget) {
	const { manifest } = pkg
	const problems = exportProblems(pkg, hasTarget)
	const entries = ['main', 'module', 'types'].filter((key) => key in manifest).map((key) => [key, manifest[key]])
	if (typeof manifest.bin === 'string') entries.push(['bin', manifest.bin])
	else for (const [name, target] of Object.entries(manifest.bin ?? {})) entries.push([`bin.${name}`, target])
	for (const [field, path] of entries) {
		const target = typeof path === 'string' && `./${path.replace(/^\.\//, '')}`
		if (!target || target.includes('*') || target.includes('//') || !validTarget(target) || !hasTarget(target)) {
			problems.push(`${manifest.name} ${field}: invalid or missing target ${JSON.stringify(path)}`)
		}
	}
	return problems
}

function selectCondition(value, conditions) {
	if (typeof value === 'string' || value === null) return value
	if (Array.isArray(value))
		return value.map((entry) => selectCondition(entry, conditions)).find((entry) => entry != null)
	if (value && typeof value === 'object') {
		for (const [key, entry] of Object.entries(value)) {
			if (key === 'default' || conditions.has(key)) {
				const target = selectCondition(entry, conditions)
				if (target !== undefined) return target
			}
		}
	}
}

function manifestTarget(manifest, subpath, mode, types) {
	if (manifest.exports === undefined) {
		if (subpath !== '.') return subpath
		const legacy = (types && manifest.types) || manifest.main || 'index.js'
		return `./${legacy.replace(/^\.\//, '')}`
	}
	const entries = exportEntries(manifest.exports)
	const conditions = new Set(['node', 'node-addons', mode, ...(types ? ['types'] : [])])
	const exact = entries.find(([key]) => key === subpath)
	if (exact) return selectCondition(exact[1], conditions)
	const patterns = entries
		.filter(([key]) => key.includes('*'))
		.sort(([a], [b]) => b.indexOf('*') - a.indexOf('*') || b.length - a.length)
	for (const [key, entry] of patterns) {
		const [prefix, suffix] = key.split('*')
		if (subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= prefix.length + suffix.length) {
			return selectCondition(entry, conditions)?.replaceAll(
				'*',
				subpath.slice(prefix.length, subpath.length - suffix.length),
			)
		}
	}
}

/**
 * Map an exported runtime condition to its source before preparing a release.
 * @param {SmokePackage} pkg
 * @param {'import' | 'require'} mode
 * @returns {string | undefined}
 */
export function sourcePackageEntry(pkg, mode) {
	const target = manifestTarget(pkg.manifest, '.', mode, false)
	if (validTarget(target)) {
		const path = join(pkg.dir, target)
		if (target.startsWith('./src/') && isFile(path)) return path
		const source = buildSource(pkg, target)
		if (source) return source
	}
	const exts = mode === 'require' ? ['cts', 'cjs', 'ts', 'js', 'mts', 'mjs'] : ['mts', 'mjs', 'ts', 'js', 'cts', 'cjs']
	return exts.map((ext) => join(pkg.dir, 'src', `index.${ext}`)).find(isFile)
}

/**
 * Check statically named workspace imports, following the selected module condition and barrel bindings.
 * @template {SmokePackage} P
 * @param {P[]} packages
 * @param {string[] | Set<string>} paths
 * @param {(pkg: P, mode: 'import' | 'require') => string | undefined} [sourceEntry] Source resolver before dist exists.
 * @returns {{ path: string, message: string, name?: string, specifier: string }[]}
 */
export function inspectModules(packages, paths, sourceEntry) {
	const findings = []
	const modules = new Map()
	const byName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]))
	const options = { allowJs: true, module: ts.ModuleKind.NodeNext, noLib: true, noResolve: true, types: [] }
	const text = (node) => (node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined)

	const program = ts.createProgram([...paths], options)
	function inspect(path) {
		if (modules.has(path)) return modules.get(path)
		const owner = program.getSourceFile(path) ? program : ts.createProgram([path], options)
		const source = owner.getSourceFile(path)
		const checker = owner.getTypeChecker()
		const symbol = source && checker.getSymbolAtLocation(source)
		const exports = new Map()
		for (const exported of symbol ? checker.getExportsOfModule(symbol) : []) {
			const local = exported.declarations?.find(
				(decl) => ts.isExportSpecifier(decl) && !decl.parent.parent.moduleSpecifier,
			)
			const binding = local ? checker.getExportSpecifierLocalTargetSymbol(local) : exported
			if (!binding?.declarations?.length) continue
			const runtime =
				binding.flags & (ts.SymbolFlags.Value | ts.SymbolFlags.Alias) &&
				!exported.declarations?.every(ts.isTypeOnlyImportOrExportDeclaration)
			exports.set(exported.name, Boolean(runtime))
		}
		const references = []
		const commonJS =
			/\.c[jt]s$/.test(path) ||
			(path.endsWith('.js') &&
				source?.impliedNodeFormat === ts.ModuleKind.CommonJS &&
				!source.statements.some(
					(node) =>
						ts.isImportDeclaration(node) ||
						ts.isExportDeclaration(node) ||
						ts.isExportAssignment(node) ||
						node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
				))
		const info = { exports, references, commonJS }
		modules.set(path, info)
		if (!source) return info

		const defaultMode = /\.[c]([jt])s$/.test(path) ? 'require' : 'import'
		const add = (specifier, mode = defaultMode, name, types = false, star = false, exported) => {
			if (specifier)
				references.push({ specifier, name, mode, types: types || source.isDeclarationFile, star, exported })
		}
		const requiredModule = (node) =>
			node &&
			ts.isCallExpression(node) &&
			text(node.expression) === 'require' &&
			node.arguments[0] &&
			ts.isStringLiteralLike(node.arguments[0])
				? node.arguments[0].text
				: undefined
		const addNamespaceUse = (node, name, star = false) => {
			const binding = node && ts.isIdentifier(node) && checker.getSymbolAtLocation(node)?.declarations?.[0]
			if (binding && ts.isNamespaceImport(binding)) {
				add(text(binding.parent.parent.moduleSpecifier), defaultMode, name, binding.parent.isTypeOnly, star)
				return
			}
			let initializer = binding && ts.isVariableDeclaration(binding) ? binding.initializer : node
			if (initializer && ts.isAwaitExpression(initializer)) initializer = initializer.expression
			if (
				initializer &&
				ts.isCallExpression(initializer) &&
				initializer.expression.kind === ts.SyntaxKind.ImportKeyword
			) {
				add(text(initializer.arguments[0]), 'import', name, false, star)
			} else {
				add(requiredModule(initializer), 'require', name, false, star)
			}
		}

		function visit(node) {
			if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
				const specifier = text(node.moduleSpecifier)
				const clause = ts.isImportDeclaration(node) ? node.importClause : node
				const bindings = ts.isImportDeclaration(node) ? clause?.namedBindings : node.exportClause
				const star = ts.isExportDeclaration(node) && !bindings
				add(specifier, defaultMode, undefined, clause?.isTypeOnly, star)
				if (clause?.name) add(specifier, defaultMode, 'default', clause.isTypeOnly)
				for (const item of bindings?.elements ?? []) {
					if (!specifier && ts.isExportSpecifier(item)) {
						const local = checker.getExportSpecifierLocalTargetSymbol(item)?.declarations?.[0]
						if (local && ts.isImportSpecifier(local)) {
							const clause = local.parent.parent
							add(
								text(clause.parent.moduleSpecifier),
								defaultMode,
								text(local.propertyName ?? local.name),
								clause.isTypeOnly || local.isTypeOnly || item.isTypeOnly,
								false,
								text(item.name),
							)
						} else if (local && ts.isImportClause(local)) {
							add(
								text(local.parent.moduleSpecifier),
								defaultMode,
								'default',
								local.isTypeOnly || item.isTypeOnly,
								false,
								text(item.name),
							)
						}
					}
					add(
						specifier,
						defaultMode,
						text(item.propertyName ?? item.name),
						clause?.isTypeOnly || item.isTypeOnly,
						false,
						ts.isExportDeclaration(node) ? text(item.name) : undefined,
					)
				}
			} else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
				let qualifier = node.qualifier
				while (qualifier && ts.isQualifiedName(qualifier)) qualifier = qualifier.left
				add(text(node.argument.literal), defaultMode, text(qualifier), true)
			} else if (ts.isExternalModuleReference(node)) {
				add(text(node.expression), 'require')
			} else if (ts.isCallExpression(node)) {
				if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(text(node.arguments[0]), 'import')
				add(requiredModule(node), 'require')
				// Rollup and esbuild write CommonJS star re-exports in these forms.
				if (ts.isPropertyAccessExpression(node.expression) && node.expression.getText() === 'Object.keys') {
					const loop = node.parent
					if (
						ts.isPropertyAccessExpression(loop) &&
						loop.name.text === 'forEach' &&
						/defineProperty\(exports,/.test(loop.parent.getText())
					) {
						addNamespaceUse(node.arguments[0], undefined, true)
					}
				} else if (text(node.expression) === '__reExport' && text(node.arguments[0]) === 'exports') {
					addNamespaceUse(node.arguments[1], undefined, true)
				}
			} else if (
				ts.isBinaryExpression(node) &&
				node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
				node.left.getText() === 'module.exports'
			) {
				addNamespaceUse(node.right, undefined, true)
			} else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
				const property = ts.isPropertyAccessExpression(node)
					? text(node.name)
					: node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text
				if (property) addNamespaceUse(node.expression, property)
			} else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
				for (const item of node.name.elements) {
					if (!item.dotDotDotToken) addNamespaceUse(node.initializer, text(item.propertyName ?? item.name))
				}
			}
			ts.forEachChild(node, visit)
		}
		visit(source)
		return info
	}

	function resolveImport(from, { specifier, mode, types }) {
		const [, name, subpath = ''] = /^(@tevm\/[^/]+)(\/.*)?$/.exec(specifier) ?? []
		if (name) {
			const pkg = byName.get(name)
			if (!pkg) return
			if (sourceEntry && !subpath) return sourceEntry(pkg, mode)
			const target = manifestTarget(pkg.manifest, subpath ? `.${subpath}` : '.', mode, types)
			if (!validTarget(target)) return
			const path = join(pkg.dir, target)
			return isFile(path) ? path : buildSource(pkg, target)
		}
		if (specifier.startsWith('.')) {
			const path = resolve(dirname(from), specifier)
			if (isFile(path) && !types) return path
			const stem = path.replace(/\.[cm]?js$/, '')
			const extensions = path.endsWith('.mjs')
				? ['.mts', '.d.mts']
				: path.endsWith('.cjs')
					? ['.cts', '.d.cts']
					: ['.ts', '.d.ts', '.tsx']
			return [...extensions.map((ext) => stem + ext), path, join(path, 'index.js')].find(isFile)
		}
		if (types) return ts.resolveModuleName(specifier, from, options, ts.sys).resolvedModule?.resolvedFileName
		try {
			return createRequire(from).resolve(specifier)
		} catch {
			return undefined
		}
	}

	function hasExport(path, ref, seen = new Set()) {
		const binding = JSON.stringify([path, ref.name])
		if (seen.has(binding)) return false
		seen.add(binding)
		const info = inspect(path)
		const namedForward = info.references.find((forward) => forward.exported === ref.name)
		if (namedForward) {
			const target = resolveImport(path, namedForward)
			// Source preflight can run before third-party dependencies have been
			// linked. Their explicit named re-exports are checked again by smoke.
			if (
				!target &&
				sourceEntry &&
				!namedForward.specifier.startsWith('.') &&
				!namedForward.specifier.startsWith('@tevm/')
			) {
				return ref.types || !namedForward.types
			}
			return (
				target && (ref.types || !namedForward.types) && hasExport(target, { ...ref, name: namedForward.name }, seen)
			)
		}
		if (info.exports.has(ref.name) && (ref.types || info.exports.get(ref.name))) return true
		// ESM import of a CommonJS module always exposes module.exports as its default.
		if (ref.name === 'default') return !ref.types && ref.mode === 'import' && info.commonJS
		return info.references.some((forward) => {
			if (!forward.star || (forward.types && !ref.types)) return false
			const target = resolveImport(path, forward)
			return target && hasExport(target, ref, new Set(seen))
		})
	}

	for (const path of paths) {
		const seen = new Set()
		for (const ref of inspect(path).references) {
			if (!ref.specifier.startsWith('@tevm/')) continue
			// Source preflight checks runtime bindings for package roots with a source entry.
			if (sourceEntry && (ref.types || !ref.name || !byName.has(ref.specifier))) continue
			const target = resolveImport(path, ref)
			const problem = !target
				? 'cannot resolve workspace export'
				: ref.name && !hasExport(target, ref)
					? `missing export ${JSON.stringify(ref.name)}`
					: undefined
			if (!problem) continue
			const message = `${ref.mode}${ref.types ? ' types' : ''} ${ref.specifier}: ${problem}`
			if (seen.has(message)) continue
			seen.add(message)
			findings.push({ path, message, name: ref.name, specifier: ref.specifier })
		}
	}
	return findings
}

export function verifyStatic(root, packages = workspacePackages(root), { sourceImports = true } = {}) {
	const findings = []
	const packagesByDir = new Map(packages.map((pkg) => [pkg.dir, pkg]))
	const built = new Set()
	for (const pkg of packages) {
		const paths = [...filesIn(pkg.dir, packagesByDir)]
		findings.push(
			...paths.filter((path) => path.endsWith('.tgz')).map((path) => `${relative(root, path)}: stray tarball`),
		)
		const dist = join(pkg.dir, 'dist', '/')
		for (const path of paths) if (path.startsWith(dist) && emitted.test(path)) built.add(path)

		findings.push(
			...(isPublishable(root, pkg) ? entryProblems : exportProblems)(
				pkg,
				(target) =>
					hasExportFile(pkg.dir, target) || buildSource(pkg, target) || isWasiBuildOutput(pkg, target, packagesByDir),
			),
		)
		// The tevm facade emits beside its source. Check its runtime files too.
		if (pkg.manifest.name === 'tevm') {
			for (const [, value] of exportEntries(pkg.manifest.exports)) {
				for (const { target } of exportLeaves(value)) {
					if (!validTarget(target) || !/\.[cm]?js$/.test(target)) continue
					const path = join(pkg.dir, target)
					if (isFile(path)) built.add(path)
				}
			}
		}
	}
	findings.push(...inspectModules(packages, built).map(({ path, message }) => `${relative(root, path)}: ${message}`))

	const common = packages.find(({ manifest }) => manifest.name === '@tevm/common')
	let commonEntry
	let viemVersion
	try {
		if (!common) throw new Error('@tevm/common is missing from the workspace')
		const target = manifestTarget(common.manifest, '.', 'import', false)
		if (!validTarget(target)) throw new Error('missing ESM export')
		const builtEntry = isFile(join(common.dir, target))
		const source = buildSource(common, target)
		commonEntry = builtEntry ? join(common.dir, target) : source
		if (!commonEntry) throw new Error(`missing ESM entry ${target}`)
		viemVersion = createRequire(join(common.dir, 'package.json'))('viem/package.json').version
		const specifiers = builtEntry ? ['@tevm/common'] : []
		if (source && (!builtEntry || sourceImports)) specifiers.push(pathToFileURL(source).href)
		for (const specifier of specifiers) {
			run(
				process.execPath,
				['--input-type=module', '--eval', `await import(${JSON.stringify(specifier)})`],
				common.dir,
				`ESM import ${specifier}`,
			)
		}
	} catch (error) {
		findings.push(`@tevm/common against installed viem${viemVersion ? ` ${viemVersion}` : ''}: ${error.message}`)
	}
	return { findings, builtCount: built.size, commonEntry: commonEntry && relative(root, commonEntry), viemVersion }
}

const dependencyFields = ['dependencies', 'optionalDependencies', 'peerDependencies']

const integrityOf = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`
const packedManifest = (archive, label) =>
	JSON.parse(run('tar', ['-xOzf', archive, 'package/package.json'], dirname(archive), `${label} manifest`))

/**
 * Verify compatibility and exact prerelease runtime pins between packed packages.
 * A registry serving one candidate cannot expose drift after a later publish.
 * @param {Record<string, any>[]} manifests Packed manifests.
 * @returns {string[]}
 */
export function internalRangeProblems(manifests) {
	const versions = new Map(manifests.map(({ name, version }) => [name, version]))
	const problems = []
	for (const manifest of manifests) {
		for (const field of dependencyFields) {
			for (const [name, range] of Object.entries(manifest[field] ?? {})) {
				const version = versions.get(name)
				if (version === undefined) continue
				if (typeof range === 'string' && satisfiesRange(version, range)) {
					if (field !== 'peerDependencies' && parseSemver(version)?.prerelease && range !== version) {
						problems.push(
							`${manifest.name} ${field}.${name}: pin the packed prerelease to ${version}, found ${JSON.stringify(range)}`,
						)
					}
					continue
				}
				problems.push(
					`${manifest.name} ${field}.${name}: range ${JSON.stringify(range)} excludes the packed candidate ${version}`,
				)
			}
		}
	}
	return problems
}

/**
 * Describe the npm and Yarn consumers of the packed candidates.
 * npm lists the whole local closure because an override must name a direct dependency.
 * Yarn lists only the roots and their peers, so Plug'n'Play rejects every undeclared import.
 * @param {Map<string, { archive: string, manifest: Record<string, any> }>} archives
 * @param {string} typescriptVersion Exact compiler version for the Yarn type check.
 * @returns {{ npm: Record<string, any>, yarn: Record<string, any> }}
 */
export function consumerManifests(archives, typescriptVersion) {
	for (const root of consumerRoots) {
		if (!archives.has(root)) throw new Error(`The publishable ${root} package is missing`)
	}
	const spec = (name) => `file:${archives.get(name).archive}`
	const local = []
	const pending = [...consumerRoots]
	for (const name of pending) {
		if (local.includes(name)) continue
		local.push(name)
		for (const field of dependencyFields) {
			for (const dependency of Object.keys(archives.get(name).manifest[field] ?? {})) {
				if (archives.has(dependency)) pending.push(dependency)
			}
		}
	}
	// A consumer supplies the required peers of what it installs directly.
	const peers = {}
	const localPeers = {}
	for (const root of consumerRoots) {
		const { peerDependencies = {}, peerDependenciesMeta = {} } = archives.get(root).manifest
		for (const [name, range] of Object.entries(peerDependencies)) {
			if (peerDependenciesMeta[name]?.optional) continue
			if (archives.has(name)) localPeers[name] = spec(name)
			else peers[name] ??= range
		}
	}
	const pinned = Object.fromEntries(local.map((name) => [name, spec(name)]))
	const base = { name: 'tevm-publish-smoke-consumer', version: '0.0.0', private: true, type: 'module' }
	return {
		npm: {
			...base,
			dependencies: { ...peers, ...pinned },
			overrides: Object.fromEntries(local.map((name) => [name, `$${name}`])),
		},
		yarn: {
			...base,
			packageManager: `yarn@${YARN_VERSION}`,
			dependencies: {
				...peers,
				...localPeers,
				...Object.fromEntries(consumerRoots.map((name) => [name, spec(name)])),
			},
			devDependencies: { typescript: typescriptVersion },
			resolutions: pinned,
		},
	}
}

/** Keep inherited Yarn settings out of both production and test consumers. */
export function pinnedYarnEnvironment() {
	const yarnEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !/^(?:yarn|berry)_/i.test(key)))
	yarnEnv.COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
	return yarnEnv
}

/**
 * Use Corepack's exact Yarn release for the Plug'n'Play consumer.
 * @param {string} cwd
 * @param {typeof run} execute
 * @returns {(args: string[], check: string) => string}
 */
export function pinnedYarn(cwd, execute = run) {
	const yarnEnv = pinnedYarnEnvironment()
	const yarn = (args, check) => execute('corepack', [`yarn@${YARN_VERSION}`, ...args], cwd, check, yarnEnv)
	const version = yarn(['--version'], `resolve Yarn ${YARN_VERSION}`)
	if (version !== YARN_VERSION) {
		throw new Error(`The Plug'n'Play consumer requires Yarn ${YARN_VERSION}; Corepack reports ${version}`)
	}
	return yarn
}

const runtimeSmoke = `
const client = createMemoryClient();
try {
	const block = await client.getBlockNumber();
	assert.equal(typeof block, 'bigint');
} finally {
	if (typeof client.close === 'function') await client.close();
	else await client.tevmClose?.();
}`
const clientTypeSmoke = `const block = createMemoryClient().getBlockNumber();
const _number: Promise<bigint> = block;
type IsAny<T> = 0 extends (1 & T) ? true : false;
const _typed: IsAny<Awaited<typeof block>> = false;
`
const commonTypeSmoke = `const _id: number = tevmDefault.id;
type IsAny<T> = 0 extends (1 & T) ? true : false;
const _typed: IsAny<typeof tevmDefault.id> = false;
`
const typeCheckArgs = [
	'--ignoreConfig',
	'--noEmit',
	'--strict',
	'--skipLibCheck',
	'--module',
	'nodenext',
	'--target',
	'es2022',
]

/**
 * Write one runtime and one type smoke per root package and module format.
 * @param {string} dir
 * @returns {{ runtime: string[], types: string[] }} File names relative to `dir`.
 */
function writeSmokes(dir) {
	const runtime = []
	const types = []
	const write = (name, source, list) => {
		writeFileSync(join(dir, name), source)
		list.push(name)
	}
	for (const [label, specifier] of [
		['tevm', 'tevm'],
		['memory-client', '@tevm/memory-client'],
	]) {
		write(
			`smoke-${label}.mjs`,
			`import assert from 'node:assert/strict';\nimport { createMemoryClient } from '${specifier}';\n${runtimeSmoke}`,
			runtime,
		)
		write(
			`smoke-${label}.cjs`,
			`const assert = require('node:assert/strict');\nconst { createMemoryClient } = require('${specifier}');\n(async () => {${runtimeSmoke}\n})().catch(error => { console.error(error); process.exitCode = 1; });\n`,
			runtime,
		)
		write(`types-${label}.mts`, `import { createMemoryClient } from '${specifier}';\n${clientTypeSmoke}`, types)
		write(
			`types-${label}.cts`,
			`import client = require('${specifier}');\nconst { createMemoryClient } = client;\n${clientTypeSmoke}`,
			types,
		)
	}
	write(
		'smoke-common.mjs',
		"import assert from 'node:assert/strict';\nimport { tevmDefault } from '@tevm/common';\nassert.equal(tevmDefault.id, 31337);\n",
		runtime,
	)
	write(
		'smoke-common.cjs',
		"const assert = require('node:assert/strict');\nconst { tevmDefault } = require('@tevm/common');\nassert.equal(tevmDefault.id, 31337);\n",
		runtime,
	)
	write('types-common.mts', `import { tevmDefault } from '@tevm/common';\n${commonTypeSmoke}`, types)
	write(
		'types-common.cts',
		`import common = require('@tevm/common');\nconst { tevmDefault } = common;\n${commonTypeSmoke}`,
		types,
	)
	return { runtime, types }
}

/** Install the candidates with npm and run every smoke in its own process. */
function npmConsumer(dir, manifest) {
	mkdirSync(dir)
	writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
	run(
		'npm',
		['install', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', join(dir, 'npm-cache')],
		dir,
		'install isolated npm consumer',
	)
	const { runtime, types } = writeSmokes(dir)
	for (const file of runtime) run(process.execPath, [file], dir, `npm consumer runtime ${file}`)
	run(
		process.execPath,
		[createRequire(import.meta.url).resolve('typescript/bin/tsc'), ...typeCheckArgs, ...types],
		dir,
		'npm consumer ESM and CJS type resolution',
	)
}

/** Strict Plug'n'Play settings for the Yarn consumer. */
export const yarnConsumerConfig = [
	'nodeLinker: pnp',
	'pnpMode: strict',
	'pnpFallbackMode: none',
	'enableGlobalCache: false',
	'cacheFolder: ./.yarn/cache',
	'enableScripts: false',
	'enableTelemetry: false',
	'enableImmutableInstalls: false',
	`npmPreapprovedPackages: ${JSON.stringify(releasedTogether)}`,
	'',
].join('\n')

/** Install the candidates with strict Yarn Plug'n'Play and run every smoke in its own process. */
function yarnConsumer(dir, manifest) {
	mkdirSync(dir)
	writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
	// An own lockfile makes this directory the project root, whatever surrounds it.
	writeFileSync(join(dir, 'yarn.lock'), '')
	writeFileSync(join(dir, '.yarnrc.yml'), yarnConsumerConfig)
	const yarn = pinnedYarn(dir)
	yarn(['install'], "install isolated Yarn Plug'n'Play consumer")
	const { runtime, types } = writeSmokes(dir)
	for (const file of runtime) yarn(['node', file], `Yarn Plug'n'Play consumer runtime ${file}`)
	yarn(['run', 'tsc', ...typeCheckArgs, ...types], "Yarn Plug'n'Play consumer ESM and CJS type resolution")
}

const manifestDigest = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * Record the tested archives so publication can prove it ships the same bytes.
 * @param {string} dir Directory that holds the archives.
 * @param {Iterable<PackedArchive>} archives
 * @returns {string} SHA-256 of the manifest, in hex.
 */
export function writeArchiveManifest(dir, archives) {
	const packages = {}
	for (const { archive, manifest, integrity, size } of archives) {
		if (dirname(archive) !== dir) throw new Error(`${archive} is outside the archive directory ${dir}`)
		packages[manifest.name] = { version: manifest.version, file: basename(archive), integrity, size }
	}
	const bytes = `${JSON.stringify({ schema: 1, packages }, null, '\t')}\n`
	writeFileSync(join(dir, ARCHIVE_MANIFEST), bytes, { flag: 'wx', mode: 0o600 })
	return manifestDigest(bytes)
}

/**
 * Return the tested archive for one package, or throw. Publication calls this
 * and has no other source of archives.
 * @param {string} dir Archive directory written by `verifyPack`.
 * @param {{ name: string, version: string }} pkg Package about to be published.
 * @param {string | undefined} expectedDigest Manifest digest recorded when the gate passed.
 * @returns {string} Absolute archive path.
 */
export function stagedArchive(dir, pkg, expectedDigest) {
	const root = realpathSync(dir)
	let bytes
	try {
		bytes = readFileSync(join(root, ARCHIVE_MANIFEST))
	} catch {
		throw new Error(`${root} has no ${ARCHIVE_MANIFEST}: the pre-promotion gate did not pass for these archives`)
	}
	if (!expectedDigest || manifestDigest(bytes) !== expectedDigest) {
		throw new Error(`${ARCHIVE_MANIFEST} does not match the digest recorded by the pre-promotion gate`)
	}
	const { schema, packages } = JSON.parse(bytes.toString('utf8'))
	if (schema !== 1 || packages === null || typeof packages !== 'object') {
		throw new Error(`${ARCHIVE_MANIFEST} has an unknown layout`)
	}
	const id = `${pkg.name}@${pkg.version}`
	const entry = Object.hasOwn(packages, pkg.name) ? packages[pkg.name] : undefined
	if (!entry) throw new Error(`${id} has no archive tested by the pre-promotion gate`)
	if (entry.version !== pkg.version) {
		throw new Error(`${id} differs from the tested version ${entry.version}`)
	}
	if (typeof entry.file !== 'string' || basename(entry.file) !== entry.file || !entry.file.endsWith('.tgz')) {
		throw new Error(`${id} has an invalid archive name ${JSON.stringify(entry.file)}`)
	}
	const archive = join(root, entry.file)
	if (!lstatSync(archive, { throwIfNoEntry: false })?.isFile()) {
		throw new Error(`${id}: tested archive ${entry.file} is missing or is not a regular file`)
	}
	const content = readFileSync(archive)
	if (content.length !== entry.size || integrityOf(content) !== entry.integrity) {
		throw new Error(`${id}: archive ${entry.file} differs from the bytes the pre-promotion gate tested`)
	}
	const packed = packedManifest(archive, `read ${id}`)
	if (packed.name !== pkg.name || packed.version !== pkg.version) {
		throw new Error(`${id}: archive ${entry.file} contains ${packed.name}@${packed.version}`)
	}
	return archive
}

/**
 * Check every recorded archive and reject any other file, then return the manifest digest.
 * @param {string} dir
 * @returns {string} SHA-256 of the manifest, in hex.
 */
export function archiveManifestDigest(dir) {
	const root = realpathSync(dir)
	const bytes = readFileSync(join(root, ARCHIVE_MANIFEST))
	const digest = manifestDigest(bytes)
	const { packages } = JSON.parse(bytes.toString('utf8'))
	const expected = new Set([ARCHIVE_MANIFEST])
	for (const [name, { version }] of Object.entries(packages ?? {})) {
		expected.add(basename(stagedArchive(root, { name, version }, digest)))
	}
	const extra = readdirSync(root).filter((file) => !expected.has(file))
	if (extra.length) throw new Error(`${root} holds files the gate did not test: ${extra.join(', ')}`)
	if (expected.size === 1) throw new Error(`${ARCHIVE_MANIFEST} lists no archives`)
	return digest
}

function checkRegistry(dir, cwd) {
	const script = join(import.meta.dirname, 'registry-consumers.mjs')
	console.log(run(process.execPath, [script, 'candidate', dir], cwd, 'registry consumers', { PATH: process.env.PATH }))
}

// Publication keeps its archives in a private directory outside the checkout,
// where neither a build step nor another user can replace them.
function checkArchiveDir(root, archiveDir) {
	const dir = realpathSync(archiveDir)
	const stat = statSync(dir)
	if (!stat.isDirectory()) throw new Error(`${dir} is not a directory`)
	if (inside(realpathSync(root), dir)) throw new Error(`The archive directory ${dir} must be outside the checkout`)
	if (process.platform !== 'win32' && (stat.mode & 0o077 || stat.uid !== process.getuid?.())) {
		throw new Error(`The archive directory ${dir} must be owned by this user with mode 0700`)
	}
	if (readdirSync(dir).length) throw new Error(`The archive directory ${dir} must be empty`)
	return dir
}

function packPackage(pkg, scratch) {
	const label = `pack ${pkg.manifest.name}`
	const archive = join(scratch, `${pkg.manifest.name.replace(/^@/, '').replaceAll('/', '-')}.tgz`)
	const result = JSON.parse(run('pnpm', ['pack', '--json', '--out', archive], pkg.dir, label))
	const manifest = packedManifest(archive, label)
	const files = result.files.map(({ path }) => path)
	const problems = entryProblems({ manifest }, (target) => {
		if (!target.includes('*')) return files.includes(target.slice(2))
		const pattern = new RegExp(`^${target.slice(2).split('*').map(RegExp.escape).join('.*')}$`)
		return files.some((path) => pattern.test(path))
	})
	for (const field of [...dependencyFields, 'devDependencies']) {
		for (const [name, version] of Object.entries(manifest[field] ?? {})) {
			if (version.includes('workspace:'))
				problems.push(`${manifest.name} ${field}.${name}: packed workspace protocol ${version}`)
		}
	}
	for (const key of ['name', 'version']) {
		if (manifest[key] !== pkg.manifest[key]) {
			problems.push(`${pkg.manifest.name}: packed ${key} ${manifest[key]} differs from source ${pkg.manifest[key]}`)
		}
	}
	if (problems.length) throw new Error(problems.join('\n'))
	const bytes = readFileSync(archive)
	return { archive, manifest, integrity: integrityOf(bytes), size: bytes.length }
}

/**
 * Pack every publishable package once, then install those archives into clean
 * npm and strict Yarn Plug'n'Play consumers and run runtime and type smokes.
 * With `archiveDir`, the tested archives stay there beside a manifest for publication.
 * @param {string} root
 * @param {SmokePackage[]} [packages]
 * @param {string} [tempRoot] Parent of the consumer directories.
 * @param {{ archiveDir?: string, yarn?: boolean, registry?: (dir: string, cwd: string) => void }} [options] `yarn: false` is for offline unit tests only.
 * @returns {number} Number of packed archives.
 */
export function verifyPack(
	root,
	packages = workspacePackages(root),
	tempRoot = tmpdir(),
	{ archiveDir, yarn = true, registry = yarn ? checkRegistry : undefined } = {},
) {
	const publishable = packages.filter((pkg) => isPublishable(root, pkg))
	const missing = publishable.flatMap((pkg) => entryProblems(pkg, (target) => hasExportFile(pkg.dir, target)))
	if (missing.length) throw new Error(`Build runtime and type outputs before --pack:\n${missing.join('\n')}`)

	const kept = archiveDir === undefined ? undefined : checkArchiveDir(root, archiveDir)
	const scratch = realpathSync(mkdtempSync(join(tempRoot, 'tevm-publish-smoke-')))
	try {
		const packDir = kept ?? join(scratch, 'archives')
		if (!kept) mkdirSync(packDir)
		console.log(`Packing ${publishable.length} candidate tarballs for downstream consumers`)
		const archives = new Map(publishable.map((pkg) => [pkg.manifest.name, packPackage(pkg, packDir)]))
		const manifests = [...archives.values()].map(({ manifest }) => manifest)
		const ranges = internalRangeProblems(manifests)
		if (ranges.length) throw new Error(`Packed candidates do not accept each other:\n${ranges.join('\n')}`)

		const typescriptVersion = createRequire(import.meta.url)('typescript/package.json').version
		const consumers = consumerManifests(archives, typescriptVersion)
		console.log('Checking clean npm consumer installs, runtime imports and types')
		npmConsumer(join(scratch, 'npm'), consumers.npm)
		if (yarn) {
			console.log(`Checking clean Yarn ${YARN_VERSION} Plug'n'Play consumer installs, runtime imports and types`)
			yarnConsumer(join(scratch, 'yarn'), consumers.yarn)
		}

		// Exercise the real dependency ranges before signing off on any publishable set.
		if (kept) registry?.(kept, scratch)

		// Publication must receive exactly the bytes every consumer read.
		for (const { archive, manifest, integrity } of archives.values()) {
			if (integrityOf(readFileSync(archive)) !== integrity) {
				throw new Error(`${manifest.name}: the archive changed while the consumers ran`)
			}
		}
		// The manifest exists only after every check above passed.
		if (kept) writeArchiveManifest(kept, archives.values())
		return archives.size
	} catch (error) {
		if (kept) for (const file of readdirSync(kept)) rmSync(join(kept, file), { recursive: true, force: true })
		throw error
	} finally {
		rmSync(scratch, { recursive: true, force: true })
	}
}

const usage = `Usage: node scripts/factory/verify-publish-smoke.mjs
  --static                        check built entries and workspace imports
  --pack [--archive-dir <dir>]    pack and test consumers (includes npm, pnpm and Yarn registry installs with --archive-dir)
  --archive-digest <dir>          recheck kept archives and print the manifest digest
  --staged-archive <dir> <package.json>
                                  print the tested archive for one package`

function main([mode, ...rest]) {
	if (mode === '--archive-digest' && rest.length === 1) {
		console.log(archiveManifestDigest(rest[0]))
		return
	}
	if (mode === '--staged-archive' && rest.length === 2) {
		const { name, version } = readJson(rest[1])
		console.log(stagedArchive(rest[0], { name, version }, process.env.TEVM_PUBLISH_MANIFEST_SHA256))
		return
	}
	let archiveDir
	if (mode === '--pack' && rest.length === 2 && rest[0] === '--archive-dir') [, archiveDir] = rest.splice(0)
	if (!['--static', '--pack'].includes(mode) || rest.length) throw new Error(usage)
	const packages = workspacePackages(repositoryRoot)
	// Only this repository's packages ship here. Release builds resolve sibling
	// ZEVM from the registry, and compiled common imports use the Node entry.
	const checked = mode === '--pack' ? packages.filter((pkg) => isPublishable(repositoryRoot, pkg)) : packages
	const result = verifyStatic(repositoryRoot, checked, { sourceImports: mode === '--static' })
	if (result.findings.length) throw new Error(result.findings.join('\n'))
	console.log(
		`publish smoke static passed (${checked.length} packages, ${result.builtCount} emitted files, ${result.commonEntry} with viem ${result.viemVersion})`,
	)
	if (mode === '--pack') {
		const count = verifyPack(repositoryRoot, checked, tmpdir(), { archiveDir })
		console.log(
			`publish smoke pack passed (${count} tarballs; npm and Yarn ${YARN_VERSION} Plug'n'Play consumers; ESM and CJS runtime and types for ${consumerRoots.join(', ')})${archiveDir ? `; archives kept in ${archiveDir}` : ''}`,
		)
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	try {
		main(process.argv.slice(2))
	} catch (error) {
		console.error(`publish smoke failed:\n${error.message}`)
		process.exitCode = 1
	}
}
