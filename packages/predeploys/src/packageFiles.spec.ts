import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test } from 'vitest'

// Reuse the published file rules without requiring an existing build.
test('npm keeps public declarations and excludes tests and their emitted files', () => {
	const { name, version, files } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
	const root = mkdtempSync(join(tmpdir(), 'predeploys-pack-'))
	try {
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name, version, files }))
		for (const stem of ['index', 'predeploy.spec', 'nested/predeploy.test', 'test/DaiContract.sol']) {
			for (const path of [`src/${stem}.ts`, `types/${stem}.d.ts`, `types/${stem}.d.ts.map`]) {
				const file = join(root, path)
				mkdirSync(dirname(file), { recursive: true })
				writeFileSync(file, 'export {}\n')
			}
		}
		const args = ['pack', '--dry-run', '--json', '--offline', '--ignore-scripts', '--cache', join(root, '.npm-cache')]
		const output = execFileSync('npm', args, { cwd: root, encoding: 'utf8' })
		type Pack = { files: { path: string }[] }
		// npm 11 reports an array and npm 12 keys results by package name.
		const report = JSON.parse(output) as Pack[] | Record<string, Pack>
		const packed = Array.isArray(report) ? report[0] : report[name]
		if (!packed) throw new Error(`npm pack returned no entry for ${name}`)
		expect(packed.files.map(({ path }) => path).sort()).toEqual([
			'package.json',
			'src/index.ts',
			'types/index.d.ts',
			'types/index.d.ts.map',
		])
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}, 30_000)
