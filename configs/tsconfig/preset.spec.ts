import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, normalize } from 'node:path'
import ts from 'typescript'
import { expect, test } from 'vitest'

function expectNoDiagnostics(diagnostics: readonly ts.Diagnostic[]) {
	const messages = diagnostics.map((d) => `TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
	expect(messages).toEqual([])
}

function withConsumer(files: Record<string, string>, check: (parsed: ts.ParsedCommandLine, root: string) => void) {
	const root = mkdtempSync(join(tmpdir(), 'tevm-tsconfig-'))
	try {
		const preset = join(root, 'node_modules/@tevm/tsconfig')
		mkdirSync(preset, { recursive: true })
		for (const file of ['package.json', 'base.json']) {
			copyFileSync(join(import.meta.dirname, file), join(preset, file))
		}
		const readme = readFileSync(join(import.meta.dirname, 'README.md'), 'utf8')
		const config = readme.match(/```json\s+([\s\S]*?)```/)?.[1]
		if (!config) throw new Error('Missing README tsconfig.json example')
		const configPath = join(root, 'tsconfig.json')
		writeFileSync(configPath, config)
		writeFileSync(join(root, 'package.json'), '{"type":"module"}')
		mkdirSync(join(root, 'src'))
		for (const [name, contents] of Object.entries(files)) {
			writeFileSync(join(root, 'src', name), contents)
		}

		const parsed = ts.getParsedCommandLineOfConfigFile(
			configPath,
			{},
			{
				...ts.sys,
				onUnRecoverableConfigFileDiagnostic(diagnostic) {
					throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
				},
			},
		)
		if (!parsed) throw new Error('Failed to parse tsconfig.json')
		expectNoDiagnostics(parsed.errors)
		expect(parsed.fileNames.map((file) => basename(file)).sort()).toEqual(Object.keys(files).sort())
		check(parsed, root)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}

test('the README consumer type-checks and maps declarations to types/', () => {
	withConsumer({ 'index.ts': 'export const value: number = 1\n' }, (parsed, root) => {
		const source = join(root, 'src/index.ts')
		const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true })
		expectNoDiagnostics(ts.getPreEmitDiagnostics(program))
		// A suppression accepted by TS 6 can cause TS5103 for TS 5 consumers.
		expect(parsed.options.ignoreDeprecations).toBeUndefined()
		expect(ts.getOutputFileNames(parsed, source.replaceAll('\\', '/'), false).map(normalize)).toEqual(
			expect.arrayContaining([join(root, 'types/index.d.ts'), join(root, 'types/index.d.ts.map')]),
		)
	})
})

test('one-property records are assignable exactly when the source states are a subset of the target states', () => {
	// Each shape allows strings and a subset of three other states. Absence differs from a present undefined.
	const states: Record<string, string[]> = {
		'value: string': ['string'],
		'value: string | null': ['string', 'null'],
		'value: string | undefined': ['string', 'undefined'],
		'value: string | null | undefined': ['string', 'null', 'undefined'],
		'value?: string': ['string', 'absent'],
		'value?: string | null': ['string', 'absent', 'null'],
		'value?: string | undefined': ['string', 'absent', 'undefined'],
		'value?: string | null | undefined': ['string', 'absent', 'null', 'undefined'],
	}
	const shapes = Object.entries(states)
	const declarations = shapes.map(([shape], i) => `export type Shape${i} = { ${shape} }`).join('\n')
	withConsumer({ 'shapes.ts': declarations }, (parsed, root) => {
		const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true })
		expectNoDiagnostics(ts.getPreEmitDiagnostics(program))
		const source = program.getSourceFile(join(root, 'src/shapes.ts'))
		if (!source) throw new Error('Missing shapes.ts')
		const checker = program.getTypeChecker()
		const records = shapes.map(([shape, allowed], i) => {
			const node = source.statements[i]
			if (!node || !ts.isTypeAliasDeclaration(node)) throw new Error(`Missing Shape${i}`)
			return { shape, allowed, type: checker.getTypeFromTypeNode(node.type) }
		})
		expect(records).toHaveLength(8)
		for (const from of records) {
			for (const to of records) {
				const expected = from.allowed.every((state) => to.allowed.includes(state))
				expect(checker.isTypeAssignableTo(from.type, to.type), `${from.shape} -> ${to.shape}`).toBe(expected)
			}
		}
	})
})

test('checks JavaScript and preserves possibly missing indexed values across a NodeNext import', () => {
	const files = {
		'lookup.js': `/** @typedef {Record<string, number>} Balances */
/** @param {Balances} balances */
export function lookup(balances) { return balances['alice'] }`,
		'invalid.js': `/** @type {number} */
export const count = 'wrong'`,
		'consumer.ts': `import { lookup, type Balances } from './lookup.js'
const balances: Balances = {}
export const safe: number = lookup(balances) ?? 0
export const unsafe: number = lookup(balances)
export const dotted = balances.alice`,
		'extensionless.ts': "export { lookup } from './lookup'",
		'valueImport.ts': `import { Balances } from './lookup.js'
export const empty: Balances = {}`,
	}
	withConsumer(files, (parsed) => {
		const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true })
		const errors = ts.getPreEmitDiagnostics(program).map(({ file, start, code }) => {
			if (!file || start === undefined) throw new Error(`Unexpected global diagnostic TS${code}`)
			return `${basename(file.fileName)}:${file.getLineAndCharacterOfPosition(start).line + 1} TS${code}`
		})
		expect(errors.sort()).toEqual([
			'consumer.ts:4 TS2322',
			'consumer.ts:5 TS4111',
			'extensionless.ts:1 TS2835',
			'invalid.js:2 TS2322',
			'valueImport.ts:1 TS1484',
		])
	})
})

test('declaration-only emit maps each NodeNext declaration back to its JS or TS source', () => {
	const cases = [
		['plain.js', 'plain.d.ts', 'export const a = 1'],
		['module.mjs', 'module.d.mts', 'export const b = 2'],
		// A named declaration gives TS a source span to map for the CommonJS export.
		['common.cjs', 'common.d.cts', 'const c = 3; exports.c = c'],
		['typed.ts', 'typed.d.ts', 'export const d = 4'],
		['typedModule.mts', 'typedModule.d.mts', 'export const e = 5'],
		['typedCommon.cts', 'typedCommon.d.cts', 'const f = 6; export = f'],
	] as const
	const files = Object.fromEntries(cases.map(([name, , contents]) => [name, contents]))
	withConsumer(files, (parsed, root) => {
		const program = ts.createProgram(parsed.fileNames, { ...parsed.options, emitDeclarationOnly: true })
		expectNoDiagnostics(ts.getPreEmitDiagnostics(program))
		const output = new Map<string, string>()
		const result = program.emit(undefined, (file, text) => output.set(normalize(file), text))
		expect(result.emitSkipped).toBe(false)
		expectNoDiagnostics(result.diagnostics)
		expect(output.size).toBe(cases.length * 2)
		mkdirSync(join(root, 'types'))
		for (const [source, declaration] of cases) {
			const path = join(root, 'types', declaration)
			const contents = output.get(path)
			if (!contents) throw new Error(`Missing declaration for ${source}`)
			writeFileSync(path, contents)
			const map = output.get(`${path}.map`)
			if (!map) throw new Error(`Missing map for ${declaration}`)
			expect(JSON.parse(map)).toMatchObject({
				version: 3,
				file: declaration,
				sources: [`../src/${source}`],
				mappings: expect.stringMatching(/\S/),
			})
		}

		// Only emitted declarations are available under types/ for these runtime specifiers.
		const consumer = join(root, 'consumer.mts')
		writeFileSync(
			consumer,
			`import { a } from './types/plain.js'
import { b } from './types/module.mjs'
import { c } from './types/common.cjs'
import { d } from './types/typed.js'
import { e } from './types/typedModule.mjs'
import f = require('./types/typedCommon.cjs')
export const values: [1, 2, 3, 4, 5, 6] = [a, b, c, d, e, f]`,
		)
		const downstream = ts.createProgram([consumer], { ...parsed.options, rootDir: root, noEmit: true })
		expectNoDiagnostics(ts.getPreEmitDiagnostics(downstream))
	})
})
