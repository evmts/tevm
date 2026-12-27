import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import ts from 'typescript'
import { expect, test } from 'vitest'

test('the README consumer type-checks and maps declarations to types/', () => {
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
		const source = join(root, 'src/index.ts')
		writeFileSync(source, 'export const value: number = 1\n')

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
		const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true })
		const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)]
		expect(diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([])
		// A suppression accepted by TS 6 can cause TS5103 for TS 5 consumers.
		expect(parsed.options.ignoreDeprecations).toBeUndefined()
		expect(ts.getOutputFileNames(parsed, source.replaceAll('\\', '/'), false).map(normalize)).toEqual(
			expect.arrayContaining([join(root, 'types/index.d.ts'), join(root, 'types/index.d.ts.map')]),
		)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})
