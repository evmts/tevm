import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Text } from 'ink'
import { render } from 'ink-testing-library'
import { expect, it, vi } from 'vitest'
import { createEditorProject, openEditor } from '../utils/editor.js'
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

function Command({ createParams }: { createParams: () => Promise<object> }) {
	const task = useInteractiveAction('call', 'call', {}, createParams, true)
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
