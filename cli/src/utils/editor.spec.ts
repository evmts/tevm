import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { cleanupProject, createEditorProject, executeTsFile } from './editor.js'

it('runs editor projects against the installed native host without installing a registry engine', async () => {
	const address = '0x0000000000000000000000000000000000000123'
	const directory = await createEditorProject('call', { local: true }, async () => ({
		to: address,
		value: 0n,
		stateOverride: { [address]: { code: '0x602a60005260206000f3' } },
	}))
	try {
		expect(existsSync(join(directory, '.ready'))).toBe(true)
		expect(existsSync(join(directory, 'bun.lockb'))).toBe(false)
		expect(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).dependencies).toBeUndefined()
		expect(await executeTsFile(directory)).toEqual({ rawData: `0x${'0'.repeat(62)}2a` })
	} finally {
		cleanupProject(directory)
	}
}, 30000)

it("ignores the caller's color settings when it runs the edited script", async () => {
	const directory = mkdtempSync(join(tmpdir(), 'tevm-editor-'))
	try {
		vi.stubEnv('NO_COLOR', '1')
		vi.stubEnv('FORCE_COLOR', '1')
		writeFileSync(join(directory, 'script.ts'), 'console.log([42])')
		expect(await executeTsFile(directory)).toEqual([42])
	} finally {
		vi.unstubAllEnvs()
		rmSync(directory, { recursive: true, force: true })
	}
}, 30000)

it('keeps a result that comes with stderr output, and rejects a caught or thrown script error', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'tevm-editor-'))
	const forwarded = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
	try {
		writeFileSync(join(directory, 'script.ts'), "console.error('note'); console.log('{\"ok\":true}')")
		await expect(executeTsFile(directory)).resolves.toEqual({ ok: true })
		expect(forwarded.mock.calls.map(([text]) => text).join('')).toContain('note\n')

		writeFileSync(
			join(directory, 'script.ts'),
			"try { throw new Error('reverted') } catch (error) { console.error(error) }",
		)
		await expect(executeTsFile(directory)).rejects.toThrow(/Execution returned no result[\s\S]*reverted/)

		writeFileSync(join(directory, 'script.ts'), "console.log('{\"ok\":true}'); throw new Error('script failed')")
		await expect(executeTsFile(directory)).rejects.toThrow(/Execution failed \(code 1\)[\s\S]*script failed/)
	} finally {
		forwarded.mockRestore()
		rmSync(directory, { recursive: true, force: true })
	}
})

it.each(['parameters', 'templates'] as const)('leaves no editor project when %s fail', async (stage) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-editor-'))
	try {
		vi.stubEnv('TMPDIR', root)
		vi.stubEnv('TEMP', root)
		const error = new Error(stage)
		const createParams = async () => {
			if (stage === 'parameters') throw error
			return {
				get value(): never {
					throw error
				},
			}
		}
		await expect(createEditorProject('call', {}, createParams)).rejects.toBe(error)
		expect(readdirSync(root)).toEqual([])
	} finally {
		vi.unstubAllEnvs()
		rmSync(root, { recursive: true, force: true })
	}
})
