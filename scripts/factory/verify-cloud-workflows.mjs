#!/usr/bin/env node
/**
 * Validates .smithers/workflows/*.ts, .smithers/factory.json triggers, and
 * .smithers/home.json against Smithers Cloud's exact server contracts:
 * - worker/ci/Realm.vibe (allowed imports, 64 KiB cap, Flow.make tag, CiJob DAG, payload inputs)
 * - worker/ci/Triggers.vibe (apiVersion: 1, contributes.triggers events, 5-field crons, target flows exist)
 * - @smthrs/views Home.ts (max 8 sections, max 32 blocks, no HTML tags, bounded lengths, safe URLs)
 *
 * Security invariant: untrusted workflow files are NEVER executed (no node:vm, eval, or dynamic import).
 * All verification is performed via static TypeScript AST inspection with a bounded evaluator.
 */
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { assert, readJson, repositoryRoot } from './lib.mjs'

const ALLOWED_MODULES = new Set(['@smthrs/flow', '@smthrs/plan', '@smthrs/sandbox', 'effect'])
const FLOW_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const FIVE_FIELDS_RE = /^\S+( \S+){4}$/
const TRIGGER_EVENTS = new Set(['github.push', 'github.pull_request', 'manual', 'cron'])
const HTML_TAG_RE = /<\/?[A-Za-z!?]/
const VALID_AUDIENCES = new Set(['everyone', 'contributor', 'maintainer'])
const VALID_BLOCK_TYPES = new Set([
	'text',
	'links',
	'flows',
	'prompt',
	'markdown',
	'stack',
	'app',
	'view',
	'hero',
	'code',
	'cards',
	'stats',
	'releases',
	'issues',
	'runs',
	'action',
])

const FORBIDDEN_IDENTIFIERS = new Set([
	'eval',
	'Function',
	'require',
	'process',
	'globalThis',
	'global',
	'Bun',
	'Deno',
	'module',
	'exports',
	'__dirname',
	'__filename',
])

const FORBIDDEN_PROPERTIES = new Set(['__proto__', 'prototype', 'constructor'])
const MAX_AST_STEPS = 5_000
const MAX_CALL_DEPTH = 8
const SAMPLE_INPUT = Object.freeze({
	run: 'verify:1',
	repo: 'evmts/tevm',
	sha: '0'.repeat(40),
	ref: 'refs/heads/main',
	event: 'push',
})

const SCHEMA_METHODS = new Set([
	'String',
	'Number',
	'Int',
	'Boolean',
	'Literal',
	'Literals',
	'optional',
	'optionalKey',
	'Struct',
])

const unwrapExpression = (node) => {
	let cur = node
	while (
		cur &&
		(ts.isParenthesizedExpression(cur) ||
			ts.isAsExpression(cur) ||
			ts.isSatisfiesExpression(cur) ||
			ts.isTypeAssertionExpression(cur) ||
			ts.isNonNullExpression(cur))
	) {
		cur = cur.expression
	}
	return cur
}

const getPropertyKey = (propName, name) => {
	if (ts.isIdentifier(propName) || ts.isStringLiteral(propName) || ts.isNumericLiteral(propName)) {
		return propName.text
	}
	assert(false, `${name}: unsupported computed property key in Realm workflow`)
}

/**
 * Audits an entire TypeScript AST for forbidden imports, dynamic imports, loops,
 * host/prototype escapes, and Node.capture before static evaluation.
 * @param {string} name
 * @param {ts.SourceFile} sourceFile
 */
function auditWorkflowAst(name, sourceFile) {
	const importedSymbols = new Map()

	const visit = (node) => {
		if (ts.isImportDeclaration(node)) {
			assert(ts.isStringLiteral(node.moduleSpecifier), `${name}: import specifier must be a string literal`)
			const modName = node.moduleSpecifier.text
			assert(
				ALLOWED_MODULES.has(modName),
				`${name}: forbidden import "${modName}" (Realm only allows ${[...ALLOWED_MODULES].join(', ')})`,
			)
			const clause = node.importClause
			if (clause && !clause.isTypeOnly) {
				assert(!clause.name, `${name}: default imports are not supported in Realm workflow`)
				if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
					for (const spec of clause.namedBindings.elements) {
						if (spec.isTypeOnly) continue
						const exported = spec.propertyName ? spec.propertyName.text : spec.name.text
						importedSymbols.set(spec.name.text, { modName, exported })
					}
				} else if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
					assert(false, `${name}: namespace imports are not supported in Realm workflow`)
				}
			}
			return
		}
		if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
			assert(false, `${name}: re-exports are forbidden in Realm workflow`)
		}
		if (
			ts.isWhileStatement(node) ||
			ts.isDoStatement(node) ||
			ts.isForStatement(node) ||
			ts.isForInStatement(node) ||
			ts.isForOfStatement(node) ||
			ts.isWithStatement(node) ||
			ts.isClassDeclaration(node) ||
			ts.isClassExpression(node) ||
			ts.isNewExpression(node) ||
			ts.isMetaProperty(node)
		) {
			assert(false, `${name}: forbidden syntax (${ts.SyntaxKind[node.kind]}) in Realm workflow`)
		}
		if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			assert(false, `${name}: forbidden dynamic import() in Realm workflow`)
		}
		if (ts.isPropertyAccessExpression(node)) {
			const prop = node.name.text
			assert(!FORBIDDEN_PROPERTIES.has(prop), `${name}: forbidden property access ".${prop}"`)
			if (ts.isIdentifier(node.expression)) {
				const sym = importedSymbols.get(node.expression.text)
				if (sym?.modName === '@smthrs/plan' && sym.exported === 'Node' && prop === 'capture') {
					assert(false, `${name}: forbidden Node.capture in Realm workflow`)
				}
			}
		}
		if (ts.isElementAccessExpression(node)) {
			const arg = unwrapExpression(node.argumentExpression)
			if (arg && ts.isStringLiteral(arg) && FORBIDDEN_PROPERTIES.has(arg.text)) {
				assert(false, `${name}: forbidden property access ["${arg.text}"]`)
			}
		}
		if (ts.isIdentifier(node)) {
			const parent = node.parent
			const isPropertyName =
				(ts.isPropertyAccessExpression(parent) && parent.name === node) ||
				(ts.isPropertyAssignment(parent) && parent.name === node) ||
				(ts.isMethodDeclaration(parent) && parent.name === node) ||
				(ts.isPropertySignature(parent) && parent.name === node) ||
				(ts.isBindingElement(parent) && parent.propertyName === node) ||
				ts.isTypeReferenceNode(parent) ||
				ts.isImportSpecifier(parent)
			if (!isPropertyName && FORBIDDEN_IDENTIFIERS.has(node.text)) {
				assert(false, `${name}: forbidden identifier "${node.text}" in Realm workflow`)
			}
		}
		ts.forEachChild(node, visit)
	}

	visit(sourceFile)
	return importedSymbols
}

/**
 * Evaluates a Realm workflow AST statically without executing JavaScript.
 * @param {string} name
 * @param {ts.SourceFile} sourceFile
 * @param {Map<string, { modName: string, exported: string }>} importedSymbols
 */
function evaluateWorkflowAst(name, sourceFile, importedSymbols) {
	let steps = 0
	const tick = () => {
		steps += 1
		assert(steps <= MAX_AST_STEPS, `${name}: workflow AST exceeded static evaluation step budget`)
	}

	const makeField = (node) => ({ __field: node })
	const bindings = new Map()

	for (const [localName, { modName, exported }] of importedSymbols.entries()) {
		if (modName === '@smthrs/flow' && exported === 'Flow') bindings.set(localName, { __realmBuiltin: 'Flow' })
		else if (modName === '@smthrs/plan' && exported === 'Node') bindings.set(localName, { __realmBuiltin: 'Node' })
		else if (modName === '@smthrs/sandbox' && exported === 'CiJob') bindings.set(localName, { __realmBuiltin: 'CiJob' })
		else if (modName === 'effect' && exported === 'Schema') bindings.set(localName, { __realmBuiltin: 'Schema' })
	}

	const evalExpr = (rawNode, scope, depth) => {
		tick()
		assert(depth <= MAX_CALL_DEPTH, `${name}: workflow expression exceeded max evaluation depth`)
		const node = unwrapExpression(rawNode)
		if (!node) return undefined

		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
		if (ts.isNumericLiteral(node)) return Number(node.text)
		if (node.kind === ts.SyntaxKind.TrueKeyword) return true
		if (node.kind === ts.SyntaxKind.FalseKeyword) return false
		if (node.kind === ts.SyntaxKind.NullKeyword) return null
		if (ts.isTemplateExpression(node)) {
			let out = node.head.text
			for (const span of node.templateSpans) {
				out += String(evalExpr(span.expression, scope, depth)) + span.literal.text
			}
			return out
		}
		if (ts.isIdentifier(node)) {
			if (node.text === 'undefined') return undefined
			if (scope.has(node.text)) return scope.get(node.text)
			assert(false, `${name}: unbound identifier "${node.text}" in Realm workflow`)
		}
		if (ts.isArrayLiteralExpression(node)) {
			return node.elements.map((el) => {
				assert(!ts.isSpreadElement(el), `${name}: spread elements are not supported in Realm arrays`)
				return evalExpr(el, scope, depth)
			})
		}
		if (ts.isObjectLiteralExpression(node)) {
			const obj = Object.create(null)
			for (const prop of node.properties) {
				if (ts.isPropertyAssignment(prop)) {
					const key = getPropertyKey(prop.name, name)
					assert(!FORBIDDEN_PROPERTIES.has(key), `${name}: forbidden object property "${key}"`)
					obj[key] = evalExpr(prop.initializer, scope, depth)
				} else if (ts.isShorthandPropertyAssignment(prop)) {
					const key = prop.name.text
					assert(!FORBIDDEN_PROPERTIES.has(key), `${name}: forbidden object property "${key}"`)
					obj[key] = evalExpr(prop.name, scope, depth)
				} else {
					assert(false, `${name}: unsupported object literal member (${ts.SyntaxKind[prop.kind]})`)
				}
			}
			return obj
		}
		if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
			return { __astFn: true, node, closure: new Map(scope) }
		}
		if (ts.isPrefixUnaryExpression(node)) {
			const val = evalExpr(node.operand, scope, depth)
			if (node.operator === ts.SyntaxKind.ExclamationToken) return !val
			if (node.operator === ts.SyntaxKind.MinusToken) return -Number(val)
			if (node.operator === ts.SyntaxKind.PlusToken) return +Number(val)
			assert(false, `${name}: unsupported unary operator`)
		}
		if (ts.isBinaryExpression(node)) {
			const op = node.operatorToken.kind
			if (op === ts.SyntaxKind.QuestionQuestionToken) {
				const left = evalExpr(node.left, scope, depth)
				return left !== null && left !== undefined ? left : evalExpr(node.right, scope, depth)
			}
			if (op === ts.SyntaxKind.BarBarToken) {
				const left = evalExpr(node.left, scope, depth)
				return left || evalExpr(node.right, scope, depth)
			}
			if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
				const left = evalExpr(node.left, scope, depth)
				return left && evalExpr(node.right, scope, depth)
			}
			const left = evalExpr(node.left, scope, depth)
			const right = evalExpr(node.right, scope, depth)
			if (op === ts.SyntaxKind.EqualsEqualsEqualsToken) return left === right
			if (op === ts.SyntaxKind.ExclamationEqualsEqualsToken) return left !== right
			if (op === ts.SyntaxKind.PlusToken)
				return typeof left === 'string' || typeof right === 'string' ? `${left}${right}` : Number(left) + Number(right)
			assert(false, `${name}: unsupported binary operator (${ts.SyntaxKind[op]})`)
		}
		if (ts.isConditionalExpression(node)) {
			return evalExpr(node.condition, scope, depth)
				? evalExpr(node.whenTrue, scope, depth)
				: evalExpr(node.whenFalse, scope, depth)
		}
		if (ts.isPropertyAccessExpression(node)) {
			const obj = evalExpr(node.expression, scope, depth)
			const prop = node.name.text
			if (obj && obj.__realmBuiltin === 'Schema') {
				if (prop === 'String') return makeField({ type: 'string' })
				if (prop === 'Number') return makeField({ type: 'number' })
				if (prop === 'Int') return makeField({ type: 'integer' })
				if (prop === 'Boolean') return makeField({ type: 'boolean' })
				if (SCHEMA_METHODS.has(prop)) return { __schemaMethod: prop }
				return { __schemaInert: true }
			}
			if (obj && obj.__realmBuiltin === 'CiJob' && prop === 'Result') {
				return makeField({ type: 'object' })
			}
			if (obj && typeof obj === 'object' && Object.hasOwn(obj, prop)) {
				return obj[prop]
			}
			return undefined
		}
		if (ts.isCallExpression(node)) {
			return evalCall(node, scope, depth)
		}
		assert(false, `${name}: unsupported expression (${ts.SyntaxKind[node.kind]}) in Realm workflow`)
	}

	const invokeAstFn = (fnVal, args, depth) => {
		assert(fnVal && fnVal.__astFn === true, `${name}: expected callable AST function`)
		const nextScope = new Map(fnVal.closure)
		fnVal.node.parameters.forEach((param, idx) => {
			assert(ts.isIdentifier(param.name), `${name}: destructuring parameters are not supported in Realm workflow`)
			nextScope.set(param.name.text, args[idx])
		})
		const body = fnVal.node.body
		if (!ts.isBlock(body)) {
			return evalExpr(body, nextScope, depth + 1)
		}
		for (const stmt of body.statements) {
			if (ts.isVariableStatement(stmt)) {
				for (const decl of stmt.declarationList.declarations) {
					assert(ts.isIdentifier(decl.name) && decl.initializer, `${name}: invalid local binding`)
					nextScope.set(decl.name.text, evalExpr(decl.initializer, nextScope, depth + 1))
				}
			} else if (ts.isReturnStatement(stmt)) {
				return stmt.expression ? evalExpr(stmt.expression, nextScope, depth + 1) : undefined
			} else {
				assert(false, `${name}: unsupported statement (${ts.SyntaxKind[stmt.kind]}) in function body`)
			}
		}
		return undefined
	}

	const evalCall = (node, scope, depth) => {
		const args = node.arguments.map((arg) => {
			assert(!ts.isSpreadElement(arg), `${name}: spread arguments are not supported in Realm workflow`)
			return evalExpr(arg, scope, depth)
		})
		const callee = unwrapExpression(node.expression)
		if (ts.isPropertyAccessExpression(callee)) {
			const receiver = evalExpr(callee.expression, scope, depth)
			const prop = callee.name.text
			if (receiver && receiver.__realmBuiltin === 'Flow' && prop === 'make') {
				return {
					__smithersFlow: true,
					tag: args[0],
					body: args[1]?.body,
					payload: args[1]?.payload,
				}
			}
			if (receiver && receiver.__realmBuiltin === 'Node' && prop === 'all') {
				return { kind: 'all', members: args[0] }
			}
			if (receiver && receiver.__realmBuiltin === 'CiJob' && prop === 'make') {
				const job = {
					name: args[0],
					steps: args[1]?.steps,
					machine: args[1]?.machine,
					needs: args[1]?.needs,
				}
				return { __ciJob: true, job }
			}
			if (receiver && receiver.__ciJob === true && prop === 'call') {
				return { kind: 'job', job: receiver.job }
			}
			if (receiver && receiver.__realmBuiltin === 'Schema') {
				if (prop === 'Literal') return makeField({ type: typeof args[0], enum: [args[0]] })
				if (prop === 'Literals') {
					const vals = args[0]
					return makeField({
						type: Array.isArray(vals) && vals.length ? typeof vals[0] : 'unknown',
						enum: vals,
					})
				}
				if (prop === 'optional' || prop === 'optionalKey') {
					return args[0]?.__field ? makeField({ ...args[0].__field, optional: true }) : { __schemaInert: true }
				}
				if (prop === 'Struct') return makeField({ type: 'object', fields: args[0] })
				return { __schemaInert: true }
			}
			if (receiver?.__field) {
				if (prop === 'annotate') {
					const notes = args[0]
					const kept = {}
					for (const key of ['title', 'description', 'default']) {
						if (notes && Object.hasOwn(notes, key)) kept[key] = notes[key]
					}
					return makeField({ ...receiver.__field, ...kept })
				}
				if (prop === 'check') return receiver
				if (prop === 'pipe') return receiver
			}
			if (Array.isArray(receiver) && prop === 'join') {
				return receiver.map((item) => String(item)).join(args[0] ?? ',')
			}
			assert(false, `${name}: unsupported method call ".${prop}()" in Realm workflow`)
		}
		const target = evalExpr(callee, scope, depth)
		return invokeAstFn(target, args, depth)
	}

	let defaultExportExpr = null
	for (const stmt of sourceFile.statements) {
		if (ts.isImportDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) {
			continue
		}
		if (ts.isVariableStatement(stmt)) {
			assert(
				(stmt.declarationList.flags & ts.NodeFlags.Const) !== 0,
				`${name}: top-level bindings must use const in Realm workflow`,
			)
			for (const decl of stmt.declarationList.declarations) {
				assert(ts.isIdentifier(decl.name) && decl.initializer, `${name}: invalid top-level binding`)
				bindings.set(decl.name.text, evalExpr(decl.initializer, bindings, 0))
			}
			continue
		}
		if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
			defaultExportExpr = stmt.expression
			continue
		}
		assert(false, `${name}: unsupported top-level statement (${ts.SyntaxKind[stmt.kind]}) in Realm workflow`)
	}

	assert(defaultExportExpr !== null, `${name}: missing default export Flow.make(...)`)
	const flow = evalExpr(defaultExportExpr, bindings, 0)
	return { flow, invokeAstFn }
}

/**
 * Statically verifies Smithers Cloud's QuickJS Realm.plan & Realm.describe contracts on one workflow file
 * without executing any untrusted code.
 * @param {string} name
 * @param {string} source
 */
export async function verifyWorkflowRealm(name, source) {
	assert(FLOW_NAME_RE.test(name), `Invalid workflow name: ${name}`)
	assert(Buffer.byteLength(source, 'utf8') <= 64 * 1024, `${name}: exceeds 64 KiB Realm limit`)

	const sourceFile = ts.createSourceFile(`${name}.ts`, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const importedSymbols = auditWorkflowAst(name, sourceFile)
	const { flow, invokeAstFn } = evaluateWorkflowAst(name, sourceFile, importedSymbols)

	assert(flow && flow.__smithersFlow === true, `${name}: default export must be Flow.make(...)`)
	assert(flow.tag === name, `${name}: Flow.make tag "${flow.tag}" must match filename "${name}"`)
	assert(
		flow.body && flow.body.__astFn === true,
		`${name}: Flow.make body must be a plain function (Realm does not expose Node.capture)`,
	)

	// Verify payload literal (for manual-run forms)
	if (flow.payload !== undefined) {
		assert(flow.payload !== null && typeof flow.payload === 'object', `${name}: payload must be a field literal object`)
		for (const [fieldName, fieldVal] of Object.entries(flow.payload)) {
			if (['run', 'repo', 'sha', 'ref', 'event'].includes(fieldName)) continue
			assert(
				fieldVal?.__field,
				`${name}: payload field "${fieldName}" is not a Realm-describable primitive/literal Schema`,
			)
		}
	}

	// Plan with sample payload and validate CiJob DAG statically
	const rootNode = invokeAstFn(flow.body, [SAMPLE_INPUT], 0)
	const jobs = []
	const walk = (node, depth) => {
		assert(depth <= 8 && node && typeof node === 'object', `${name}: invalid plan node`)
		if (node.kind === 'job') {
			jobs.push(node.job)
			return
		}
		assert(
			node.kind === 'all' && node.members && typeof node.members === 'object',
			`${name}: unsupported plan node kind`,
		)
		for (const member of Object.values(node.members)) walk(member, depth + 1)
	}
	walk(rootNode, 0)
	assert(jobs.length >= 1, `${name}: planned zero jobs`)

	const seen = new Set()
	for (const job of jobs) {
		assert(typeof job.name === 'string' && job.name.length > 0, `${name}: job missing name`)
		assert(!seen.has(job.name), `${name}: duplicate job name "${job.name}"`)
		assert(Array.isArray(job.steps) && job.steps.length > 0, `${name}: job "${job.name}" has no steps`)
		for (const step of job.steps) {
			assert(
				typeof step.name === 'string' && typeof step.run === 'string' && step.run.length > 0,
				`${name}: invalid step in job "${job.name}"`,
			)
		}
		for (const need of job.needs ?? []) {
			assert(seen.has(need), `${name}: job "${job.name}" needs "${need}" which was not declared earlier in the plan`)
		}
		seen.add(job.name)
	}
	return { name, jobCount: jobs.length, jobs: jobs.map((j) => j.name) }
}

/**
 * Validates .smithers/home.json against @smthrs/views Home.ts bounds.
 * @param {unknown} home
 */
export function verifyHomeSchema(home) {
	assert(home && typeof home === 'object' && !Array.isArray(home), 'home.json must be an object')
	const { blocks, sections, contributors = 'role', docs } = /** @type {any} */ (home)
	assert(contributors === 'role' || contributors === 'anyone', 'home.json contributors must be "role" or "anyone"')
	if (docs !== undefined) {
		assert(typeof docs === 'string' && /^https:\/\/[^\s<>"'@]+$/i.test(docs), 'home.json docs must be an https URL')
	}
	const list =
		Array.isArray(sections) && blocks === undefined
			? sections
			: Array.isArray(blocks) && sections === undefined
				? [{ audience: 'everyone', blocks }]
				: null
	assert(list !== null, 'home.json must declare either sections or blocks (not both)')
	assert(list.length <= 8, `home.json declares ${list.length} sections (max 8)`)

	const assertNoHtml = (value, label, maxLen) => {
		if (value === undefined) return
		assert(
			typeof value === 'string' && value.length > 0 && value.length <= maxLen,
			`${label} invalid length (max ${maxLen})`,
		)
		assert(!HTML_TAG_RE.test(value), `${label} must not contain raw HTML tags`)
	}
	const assertSafeUrl = (value, label) => {
		if (value === undefined) return
		assert(typeof value === 'string' && value.length > 0 && value.length <= 2048, `${label} invalid URL length`)
		assert(
			/^(?:https?:\/\/(?![/?#])|\/(?!\/))/i.test(value),
			`${label} must be http(s) or origin-relative path: ${value}`,
		)
		const hasControlChar = [...value].some((ch) => {
			const code = ch.charCodeAt(0)
			return code <= 0x1f || code === 0x7f
		})
		assert(!hasControlChar && !/[\s<>"'\\]/.test(value), `${label} contains unsafe characters: ${value}`)
	}

	let totalBlocks = 0
	for (const section of list) {
		assert(section && typeof section === 'object', 'home.json section must be an object')
		const audience = section.audience ?? 'everyone'
		assert(VALID_AUDIENCES.has(audience), `home.json invalid audience "${audience}"`)
		assertNoHtml(section.title, `section(${audience}).title`, 120)
		assert(Array.isArray(section.blocks), `section(${audience}) missing blocks array`)
		for (const block of section.blocks) {
			totalBlocks += 1
			assert(totalBlocks <= 32, 'home.json exceeds maximum 32 blocks')
			assert(
				block && typeof block === 'object' && VALID_BLOCK_TYPES.has(block.type),
				`Invalid home block type: ${block?.type}`,
			)
			assertNoHtml(block.title, `${block.type}.title`, 120)
			if (block.type === 'hero') {
				assertNoHtml(block.tagline, 'hero.tagline', 280)
				assertNoHtml(block.text, 'hero.text', 280)
				assertNoHtml(block.install, 'hero.install', 280)
				if (block.actions) {
					assert(block.actions.length >= 1 && block.actions.length <= 3, 'hero.actions must have 1..3 items')
					for (const a of block.actions) {
						assertNoHtml(a.label, 'hero.action.label', 120)
						assertSafeUrl(a.url, 'hero.action.url')
					}
				}
				if (block.announcement) {
					assertNoHtml(block.announcement.label, 'hero.announcement.label', 120)
					assertSafeUrl(block.announcement.url, 'hero.announcement.url')
				}
			} else if (block.type === 'code') {
				assert(
					typeof block.code === 'string' && block.code.length > 0 && block.code.length <= 4096,
					'code block invalid length',
				)
				assertNoHtml(block.file, 'code.file', 120)
			} else if (block.type === 'stats') {
				assert(
					Array.isArray(block.stats) && block.stats.length >= 1 && block.stats.length <= 6,
					'stats must have 1..6 entries',
				)
				for (const s of block.stats) {
					assertNoHtml(s.value, 'stat.value', 120)
					assertNoHtml(s.label, 'stat.label', 120)
				}
			} else if (block.type === 'cards') {
				assert(
					Array.isArray(block.cards) && block.cards.length >= 1 && block.cards.length <= 12,
					'cards must have 1..12 entries',
				)
				for (const c of block.cards) {
					assertNoHtml(c.title, 'card.title', 120)
					assertNoHtml(c.text, 'card.text', 280)
					assertNoHtml(c.label, 'card.label', 120)
					assertSafeUrl(c.url, 'card.url')
				}
				if (block.more) {
					assertNoHtml(block.more.label, 'cards.more.label', 120)
					assertSafeUrl(block.more.url, 'cards.more.url')
				}
			} else if (block.type === 'links') {
				assert(
					Array.isArray(block.links) && block.links.length >= 1 && block.links.length <= 12,
					'links must have 1..12 entries',
				)
				for (const l of block.links) {
					assertNoHtml(l.label, 'link.label', 120)
					assertSafeUrl(l.url, 'link.url')
				}
			} else if (block.type === 'releases') {
				assert(
					Array.isArray(block.releases) && block.releases.length >= 1 && block.releases.length <= 12,
					'releases must have 1..12 entries',
				)
				for (const r of block.releases) {
					assertNoHtml(r.name, 'release.name', 120)
					assertSafeUrl(r.url, 'release.url')
					assert(/^\d{4}-\d{2}-\d{2}$/.test(r.date), `release.date must be YYYY-MM-DD: ${r.date}`)
					assertNoHtml(r.summary, 'release.summary', 280)
				}
			} else if (block.type === 'text') {
				assertNoHtml(block.text, 'text.text', 4096)
			} else if (block.type === 'action') {
				assert(typeof block.flow === 'string' && block.flow.length > 0, 'action.flow required')
				if (block.key !== undefined) assert(/^[a-z]$/.test(block.key), 'action.key must be single lowercase letter')
			}
		}
	}
	return { sections: list.length, totalBlocks }
}

/**
 * Audits all .smithers/workflows/*.ts, .smithers/factory.json triggers, and .smithers/home.json.
 * @param {string} [root]
 */
export async function verifyCloudFactory(root = repositoryRoot) {
	const workflowsDir = resolve(root, '.smithers/workflows')
	const files = (await readdir(workflowsDir))
		.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
		.sort()
	assert(files.length > 0, 'No Smithers Cloud workflows found in .smithers/workflows/')

	const planned = []
	for (const file of files) {
		const name = basename(file, '.ts')
		const source = await readFile(resolve(workflowsDir, file), 'utf8')
		planned.push(await verifyWorkflowRealm(name, source))
	}

	const factoryJson = await readJson(resolve(root, '.smithers/factory.json'))
	const triggers = factoryJson?.contributes?.triggers
	if (factoryJson.apiVersion === 1 && Array.isArray(triggers)) {
		assert(triggers.length <= 64, 'factory.json exceeds max 64 triggers')
		for (const trigger of triggers) {
			assert(TRIGGER_EVENTS.has(trigger.on), `Unsupported trigger event: ${trigger.on}`)
			assert(FLOW_NAME_RE.test(trigger.flow), `Invalid triggered flow name: ${trigger.flow}`)
			if (trigger.on === 'cron') {
				assert(
					typeof trigger.cron === 'string' && FIVE_FIELDS_RE.test(trigger.cron),
					`Invalid 5-field cron: ${trigger.cron}`,
				)
			}
			const existsWorkflow =
				existsSync(resolve(root, `.smithers/workflows/${trigger.flow}.vibe`)) ||
				existsSync(resolve(root, `.smithers/workflows/${trigger.flow}.ts`)) ||
				existsSync(resolve(root, `.smithers/flows/${trigger.flow}/flow.ts`))
			assert(existsWorkflow, `Trigger references missing workflow "${trigger.flow}"`)
		}
	}

	const homeJson = await readJson(resolve(root, '.smithers/home.json'))
	const homeStats = verifyHomeSchema(homeJson)

	return {
		ok: true,
		workflows: planned,
		triggerCount: Array.isArray(triggers) ? triggers.length : 0,
		home: homeStats,
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const result = await verifyCloudFactory()
	console.log(
		`smithers cloud factory ok: ${result.workflows.length} realm workflows (${result.workflows.map((w) => w.name).join(', ')}), ${result.triggerCount} triggers, home ${result.home.sections} sections / ${result.home.totalBlocks} blocks`,
	)
}
