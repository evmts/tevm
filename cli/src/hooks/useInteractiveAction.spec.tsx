import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Text } from 'ink'
import { render } from 'ink-testing-library'
import { expect, it, vi } from 'vitest'
import { createEditorProject, executeTsFile, openEditor } from '../utils/editor.js'
import { useInteractiveAction } from './useInteractiveAction.js'

vi.mock('../utils/editor.js', async (importOriginal) => {
	const editor = await importOriginal<typeof import('../utils/editor.js')>()
	return {
		...editor,
		createEditorProject: vi.fn(editor.createEditorProject),
		openEditor: vi.fn(async () => 0),
		executeTsFile: vi.fn(async () => 'done'),
	}
})

function Command({ createParams, input = 'call' }: { createParams: () => Promise<object>; input?: string }) {
	const task = useInteractiveAction(input, 'call', {}, createParams, true)
	return <Text>{task.error?.message ?? String(task.data ?? 'loading')}</Text>
}

it.each([true, false])('removes the editor project on unmount when setup finished first: %s', async (finished) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-interactive-'))
	vi.clearAllMocks()
	try {
		vi.stubEnv('TMPDIR', root)
		vi.stubEnv('TEMP', root)
		const params = Promise.withResolvers<object>()
		const createParams = vi.fn(() => params.promise)
		const cli = render(<Command createParams={createParams} />)
		await expect.poll(() => createParams.mock.calls.length).toBe(1)
		if (finished) {
			params.resolve({})
			await expect.poll(cli.lastFrame).toBe('done')
			expect(readdirSync(root)).toHaveLength(1)
			cli.unmount()
		} else {
			cli.unmount()
			params.resolve({})
		}
		await expect.poll(() => vi.mocked(createEditorProject).mock.settledResults[0]?.type).toBe('fulfilled')
		await expect.poll(() => readdirSync(root)).toEqual([])
		expect(openEditor).toHaveBeenCalledTimes(finished ? 1 : 0)
	} finally {
		vi.unstubAllEnvs()
		rmSync(root, { recursive: true, force: true })
	}
})

it.each(['setup', 'editing', 'finished'])('retires the old project on input change during %s', async (phase) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-interactive-'))
	vi.clearAllMocks()
	vi.stubEnv('TMPDIR', root)
	vi.stubEnv('TEMP', root)
	const params = Promise.withResolvers<object>()
	const editor = Promise.withResolvers<number>()
	const previous = vi.fn(() => params.promise)
	if (phase === 'editing') vi.mocked(openEditor).mockReturnValueOnce(editor.promise)
	const cli = render(<Command input="old" createParams={previous} />)
	try {
		await expect.poll(() => previous.mock.calls.length).toBe(1)
		if (phase !== 'setup') {
			params.resolve({})
			await expect.poll(() => vi.mocked(openEditor).mock.calls.length).toBe(1)
			if (phase === 'finished') await expect.poll(cli.lastFrame).toBe('done')
		}
		const next = vi.fn(async () => ({}))
		cli.rerender(<Command input="new" createParams={next} />)
		await expect.poll(() => next.mock.calls.length).toBe(1)
		await expect.poll(cli.lastFrame).toBe('done')
		const current = vi.mocked(openEditor).mock.calls.at(-1)?.[0]
		params.resolve({})
		editor.resolve(0)
		await expect
			.poll(() => vi.mocked(createEditorProject).mock.settledResults.map((r) => r.type))
			.toEqual(['fulfilled', 'fulfilled'])
		expect(openEditor).toHaveBeenCalledTimes(phase === 'setup' ? 1 : 2)
		expect(executeTsFile).toHaveBeenCalledTimes(phase === 'finished' ? 2 : 1)
		expect(executeTsFile).toHaveBeenLastCalledWith(current)
		expect(readdirSync(root).map((name) => join(root, name))).toEqual([current])
		cli.unmount()
		await expect.poll(() => readdirSync(root)).toEqual([])
	} finally {
		params.resolve({})
		editor.resolve(0)
		cli.unmount()
		vi.unstubAllEnvs()
		rmSync(root, { recursive: true, force: true })
	}
})
