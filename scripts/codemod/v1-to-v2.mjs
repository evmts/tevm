#!/usr/bin/env node
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const actions = new Map([
	['tevmMine', ['blockCount', 'blocks']],
	['tevmSetAccount', ['stateDiff', 'storage']],
	['tevmDeal', ['account', 'address']],
])
const factories = ['createMemoryClient', 'createTevmNode', 'createZevmEngine']
const nodeExports = ['createTevmNode', 'createZevmEngine', 'ZevmEngine', 'TevmNode']
const clientExports = ['createMemoryClient', 'MemoryClient', ...actions.keys()]
const tevmExports = new Map([
	['tevm', [...clientExports, ...nodeExports]],
	['tevm/actions', [...actions.keys()]],
	['@tevm/actions', [...actions.keys()]],
	['tevm/memory-client', clientExports],
	['@tevm/memory-client', clientExports],
	['tevm/node', nodeExports],
	['@tevm/node', nodeExports],
])
const supportedExtensions = new Set(['.ts', '.mts', '.cts', '.tsx', '.js', '.mjs', '.cjs', '.jsx'])
const ignoredDirectories = new Set(['node_modules', 'dist', 'coverage', 'build'])
const compilerRepositories = 'https://github.com/evmts/compiler and https://github.com/evmts/tevm-bundler'
const forkWarning = 'fork.transport was removed. Configure fork with { url, blockNumber? }.'

function unwrap(node) {
	while (
		node &&
		(ts.isParenthesizedExpression(node) ||
			ts.isAsExpression(node) ||
			ts.isTypeAssertionExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isAwaitExpression(node))
	) {
		node = node.expression
	}
	return node
}

function literalText(node) {
	return node && ts.isStringLiteralLike(node) ? node.text : undefined
}

function propertyName(name) {
	if (ts.isComputedPropertyName(name)) return literalText(unwrap(name.expression))
	if (ts.isIdentifier(name) || ts.isNumericLiteral(name)) return name.text
	return literalText(name)
}

function memberName(node) {
	if (ts.isPropertyAccessExpression(node)) return node.name.text
	if (ts.isElementAccessExpression(node)) return literalText(unwrap(node.argumentExpression))
}

function exportedBinding(module, name) {
	if (!tevmExports.get(module)?.includes(name)) return
	if (actions.has(name) || factories.includes(name)) {
		return { name, optionsIndex: actions.has(name) ? 1 : 0 }
	}
	return { clientType: true }
}

function memberBinding(binding, name) {
	if (binding?.module) return exportedBinding(binding.module, name)
	if (binding?.client && actions.has(name)) return { name, optionsIndex: 0 }
}

function getResolver(sourceFile) {
	// Bind only this file so imports can be recognized even in a checkout without v1 installed.
	const options = { allowJs: true, noResolve: true, noLib: true, types: [] }
	const host = ts.createCompilerHost(options)
	host.getSourceFile = (file) => (file === sourceFile.fileName ? sourceFile : undefined)
	const checker = ts.createProgram([sourceFile.fileName], options, host).getTypeChecker()
	const resolving = new Set()

	function requireModule(node) {
		if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'require') return
		if (checker.getSymbolAtLocation(node.expression)?.declarations?.length) return
		return literalText(node.arguments[0])
	}

	function binding(node) {
		node = unwrap(node)
		if (!node) return
		if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
			return memberBinding(binding(node.expression), memberName(node))
		}
		if (ts.isCallExpression(node)) {
			const module = requireModule(node)
			if (tevmExports.has(module)) return { module }
			if (factories.includes(binding(node.expression)?.name)) return { client: true }
			return
		}
		if (!ts.isIdentifier(node)) return
		const declaration = checker.getSymbolAtLocation(node)?.declarations?.[0]
		if (!declaration || resolving.has(declaration)) return
		resolving.add(declaration)
		try {
			if (ts.isImportSpecifier(declaration)) {
				const clause = declaration.parent.parent
				if ((clause.isTypeOnly || declaration.isTypeOnly) && !ts.isTypeReferenceNode(node.parent)) return
				return exportedBinding(
					literalText(clause.parent.moduleSpecifier),
					(declaration.propertyName ?? declaration.name).text,
				)
			}
			if (ts.isNamespaceImport(declaration) && !declaration.parent.isTypeOnly) {
				return { module: literalText(declaration.parent.parent.moduleSpecifier) }
			}
			if (ts.isParameter(declaration) || ts.isVariableDeclaration(declaration)) {
				const type = declaration.type
				if (type && ts.isTypeReferenceNode(type) && binding(type.typeName)?.clientType) return { client: true }
			}
			if (ts.isVariableDeclaration(declaration) && declaration.parent.flags & ts.NodeFlags.Const) {
				return binding(declaration.initializer)
			}
			if (ts.isBindingElement(declaration) && !declaration.initializer && !declaration.dotDotDotToken) {
				const variable = declaration.parent.parent
				if (
					ts.isObjectBindingPattern(declaration.parent) &&
					ts.isVariableDeclaration(variable) &&
					variable.parent.flags & ts.NodeFlags.Const
				) {
					return memberBinding(
						binding(variable.initializer),
						propertyName(declaration.propertyName ?? declaration.name),
					)
				}
			}
		} finally {
			resolving.delete(declaration)
		}
	}

	return binding
}

function objectFields(object) {
	const fields = new Map()
	let ambiguous
	function visit(properties) {
		for (const property of properties) {
			if (ts.isSpreadAssignment(property)) {
				const spread = unwrap(property.expression)
				if (ts.isObjectLiteralExpression(spread)) visit(spread.properties)
				else ambiguous ??= property
				continue
			}
			const name = propertyName(property.name)
			if (name === undefined) {
				ambiguous ??= property
				continue
			}
			if (!fields.has(name)) fields.set(name, [])
			fields.get(name).push(property)
		}
	}
	visit(object.properties)
	return { fields, ambiguous }
}

function renameProperty(property, name, replace) {
	if (ts.isShorthandPropertyAssignment(property)) {
		replace(property.name, `${name}: ${property.name.getText()}`)
		return
	}
	const key = ts.isComputedPropertyName(property.name) ? unwrap(property.name.expression) : property.name
	const quote = ts.isStringLiteralLike(key) ? key.getText()[0] : ''
	replace(key, `${quote}${name}${quote}`)
}

function rewriteAction(action, fields, replace, warn) {
	const [before, after] = actions.get(action)
	const legacy = fields.get(before)
	if (!legacy) return
	const [property] = legacy
	if (legacy.length !== 1 || fields.has(after)) {
		warn(property, `Review conflicting "${before}" and "${after}" options manually.`)
		return
	}
	if (action === 'tevmDeal' && fields.get('amount')?.length !== 1) {
		warn(property, 'Review this tevmDeal manually. A balance update requires an explicit amount.')
		return
	}
	if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
		renameProperty(property, after, replace)
	} else {
		warn(property, `Review the "${before}" option manually.`)
	}
}

function warnLegacyInterval(fields, warn) {
	for (const mining of fields.get('mining') ?? []) {
		if (!ts.isPropertyAssignment(mining)) continue
		const value = unwrap(mining.initializer)
		if (ts.isObjectLiteralExpression(value) && objectFields(value).fields.has('interval')) {
			warn(
				mining,
				'Review mining.interval units. V1 used milliseconds. V2 uses whole seconds. Set auto: false for interval-only mining.',
			)
		}
	}
}

function rewriteMining(fields, replace, warn) {
	const legacy = fields.get('miningConfig')
	if (!legacy) return
	const [property] = legacy
	if (legacy.length !== 1 || fields.has('mining')) {
		warn(property, 'Review conflicting miningConfig and mining options manually.')
		return
	}
	if (ts.isPropertyAssignment(property) && ts.isObjectLiteralExpression(unwrap(property.initializer))) {
		const config = objectFields(unwrap(property.initializer))
		const types = config.fields.get('type')
		const blockTimes = config.fields.get('blockTime')
		const type = types?.[0]
		const mode = type && ts.isPropertyAssignment(type) && literalText(unwrap(type.initializer))
		const simple = ['manual', 'auto'].includes(mode) && config.fields.size === 1
		const interval =
			mode === 'interval' &&
			config.fields.size === 2 &&
			blockTimes?.length === 1 &&
			(ts.isPropertyAssignment(blockTimes[0]) || ts.isShorthandPropertyAssignment(blockTimes[0]))
		if (!config.ambiguous && types?.length === 1 && (simple || interval)) {
			renameProperty(property, 'mining', replace)
			renameProperty(type, 'auto', replace)
			replace(unwrap(type.initializer), String(mode === 'auto'))
			if (interval) renameProperty(blockTimes[0], 'interval', replace)
			return
		}
	}
	warn(property, 'Review this miningConfig manually. TEVM v2 uses mining.auto and mining.interval.')
}

function warnBundlerImport(specifier, warn) {
	const path = literalText(specifier)
	if (path === 'tevm/bundler' || path?.startsWith('tevm/bundler/')) {
		warn(
			specifier,
			`Bundler imports moved out of tevm. Install the standalone tools as devDependencies. See ${compilerRepositories}.`,
		)
	}
}

function rewriteOptions(call, target, replace, warn) {
	const first = call.arguments[0]
	if (first && target.optionsIndex === 1 && ts.isSpreadElement(first)) {
		warn(first, `Review ${target.name} options manually. A spread before the options argument can change its position.`)
		return
	}
	const argument = call.arguments[target.optionsIndex]
	if (!argument) return
	const options = unwrap(argument)
	if (!ts.isObjectLiteralExpression(options)) {
		warn(argument, `Review ${target.name} options manually. The codemod requires a literal options argument.`)
		return
	}
	const { fields, ambiguous } = objectFields(options)
	if (factories.includes(target.name)) warnLegacyInterval(fields, warn)
	if (target.name === 'tevmSetAccount' && fields.has('state')) {
		warn(
			fields.get('state')[0],
			'tevmSetAccount state replaced all storage in v1. V2 storage only patches slots. Migrate the clearing step explicitly.',
		)
		return
	}
	if (ambiguous) {
		warn(
			ambiguous,
			`Review ${target.name} options manually. A non-literal spread or computed key can change which options are set.`,
		)
		return
	}
	if (actions.has(target.name)) {
		rewriteAction(target.name, fields, replace, warn)
		return
	}
	for (const fork of fields.get('fork') ?? []) {
		if (!ts.isPropertyAssignment(fork)) continue
		const value = unwrap(fork.initializer)
		if (ts.isObjectLiteralExpression(value) && objectFields(value).fields.has('transport')) warn(fork, forkWarning)
	}
	rewriteMining(fields, replace, warn)
}

/**
 * Rewrite supported literal TEVM v1 options and return warnings for removed APIs.
 * @param {string} source JavaScript or TypeScript source to migrate.
 * @param {string} [fileName] Source filename, used to select the language syntax.
 * @returns {{ code: string, warnings: { line: number, message: string }[] }} Migrated source and diagnostics.
 */
export function migrateSource(source, fileName = 'source.ts') {
	const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
	const warnings = []
	const edits = []
	const warn = (node, message) =>
		warnings.push({
			line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
			message,
		})
	if (sourceFile.parseDiagnostics.length) {
		const [error] = sourceFile.parseDiagnostics
		warnings.push({
			line: sourceFile.getLineAndCharacterOfPosition(error.start ?? 0).line + 1,
			message: `Review this file manually. ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`,
		})
		return { code: source, warnings }
	}
	const replace = (node, text) => edits.push({ start: node.getStart(sourceFile), end: node.end, text })
	const binding = getResolver(sourceFile)
	function visit(node) {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) warnBundlerImport(node.moduleSpecifier, warn)
		if (ts.isCallExpression(node)) {
			const { expression } = node
			const target = binding(expression)
			if (target?.optionsIndex !== undefined) rewriteOptions(node, target, replace, warn)
			if (
				expression.kind === ts.SyntaxKind.ImportKeyword ||
				(ts.isIdentifier(expression) && expression.text === 'require')
			) {
				warnBundlerImport(node.arguments[0], warn)
			}
			if ((ts.isIdentifier(expression) ? expression.text : memberName(expression)) === 'getVm') {
				warn(expression, 'getVm() was removed. Use ZEVM events or JSON-RPC. See the TEVM 2.0 migration guide.')
			}
		}
		if (memberName(node) === 'transport' && memberName(node.expression) === 'fork') warn(node, forkWarning)
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)
	let code = source
	for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
		code = code.slice(0, start) + text + code.slice(end)
	}
	return { code, warnings: warnings.sort((a, b) => a.line - b.line) }
}

function collectFiles(path, files) {
	const stat = lstatSync(path)
	if (stat.isDirectory()) {
		for (const entry of readdirSync(path).sort()) {
			if (entry.startsWith('.') || ignoredDirectories.has(entry)) continue
			collectFiles(join(path, entry), files)
		}
	} else if (stat.isFile() && supportedExtensions.has(extname(path)) && !/\.d\.[cm]?ts$/.test(path)) {
		files.add(path)
	}
}

const usage = 'Usage: node scripts/codemod/v1-to-v2.mjs [--dry-run] <file-or-directory> [...]'

function main(args) {
	if (args.includes('--help') || args.includes('-h')) {
		process.stdout.write(`${usage}\n`)
		return 0
	}
	const paths = args.filter((arg) => arg !== '--dry-run')
	if (!paths.length || paths.some((path) => path.startsWith('-'))) throw new Error(usage)
	const files = new Set()
	for (const path of paths) collectFiles(resolve(path), files)
	if (!files.size) throw new Error('No JavaScript or TypeScript source files found.')
	const dryRun = args.includes('--dry-run')
	for (const file of files) {
		const source = readFileSync(file, 'utf8')
		const { code, warnings } = migrateSource(source, file)
		for (const { line, message } of warnings) process.stderr.write(`${file}:${line}: ${message}\n`)
		if (code === source) continue
		if (!dryRun) writeFileSync(file, code)
		process.stdout.write(`${dryRun ? 'Would update' : 'Updated'} ${file}\n`)
	}
	return 0
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
	try {
		process.exitCode = main(process.argv.slice(2))
	} catch (error) {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
		process.exitCode = 1
	}
}
