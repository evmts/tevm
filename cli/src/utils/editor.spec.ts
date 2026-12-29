import fs, { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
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

it.each(['writeFileSync', 'mkdirSync', 'symlinkSync'] as const)(
	'removes the editor project when %s fails partway through setup',
	async (method) => {
		const root = mkdtempSync(join(tmpdir(), 'tevm-editor-'))
		const error = new Error(method)
		try {
			vi.stubEnv('TMPDIR', root)
			vi.stubEnv('TEMP', root)
			// Let the first call succeed so the directory has contents to remove.
			const original = fs[method] as (...args: unknown[]) => unknown
			let calls = 0
			const spy = vi.spyOn(fs, method).mockImplementation(((...args: unknown[]) => {
				if (++calls > 1) throw error
				return original(...args)
			}) as never)
			await expect(createEditorProject('call', {}, async () => ({}))).rejects.toBe(error)
			expect(spy).toHaveBeenCalledTimes(2)
			expect(readdirSync(root)).toEqual([])
			// Cleanup removes links without following them into the installed package.
			expect(existsSync(createRequire(import.meta.url).resolve('@tevm/memory-client/package.json'))).toBe(true)
		} finally {
			vi.restoreAllMocks()
			vi.unstubAllEnvs()
			rmSync(root, { recursive: true, force: true })
		}
	},
)

it('reports the setup error when cleanup also fails', async () => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-editor-'))
	const error = new Error('setup')
	try {
		vi.stubEnv('TMPDIR', root)
		vi.stubEnv('TEMP', root)
		vi.spyOn(fs, 'symlinkSync').mockImplementation(() => {
			throw error
		})
		vi.spyOn(fs, 'rmSync').mockImplementation(() => {
			throw new Error('cleanup')
		})
		const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
		await expect(createEditorProject('call', {}, async () => ({}))).rejects.toBe(error)
		expect(stderr).toHaveBeenCalledWith('Failed to clean up project directory: cleanup\n')
	} finally {
		vi.restoreAllMocks()
		vi.unstubAllEnvs()
		rmSync(root, { recursive: true, force: true })
	}
})
