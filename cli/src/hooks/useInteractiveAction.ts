import { useEffect, useRef, useState } from 'react'
import type { CliActionOptions } from '../utils/action-types.js'
import { cleanupProject, createEditorProject, executeTsFile, openEditor } from '../utils/editor.js'
import { useCommandTask } from './useCommandTask.js'

/** Open and execute the interactive command script, releasing its project on unmount. */
export function useInteractiveAction<TParams>(
	key: string,
	actionName: string,
	options: CliActionOptions,
	createParams: (options: CliActionOptions) => TParams | Promise<TParams>,
	enabled: boolean,
) {
	const owner = useRef<{ key: string; directory?: string } | undefined>(undefined)
	const [editorActive, setEditorActive] = useState(false)
	useEffect(() => {
		const command: { key: string; directory?: string } = { key }
		owner.current = command
		setEditorActive(false)
		return () => {
			owner.current = undefined
			if (command.directory) cleanupProject(command.directory)
		}
	}, [key])
	const task = useCommandTask(
		key,
		async () => {
			const command = owner.current
			if (!command || command.key !== key) throw new Error('Command closed before setup')
			const directory = await createEditorProject(actionName, options, createParams)
			if (owner.current !== command) {
				cleanupProject(directory)
				throw new Error('Command closed before its editor opened')
			}
			command.directory = directory
			setEditorActive(true)
			try {
				const code = await openEditor(directory)
				if (code !== 0) throw new Error(`Editor exited with code ${code}`)
			} finally {
				if (owner.current === command) setEditorActive(false)
			}
			if (owner.current !== command) throw new Error('Command closed before execution')
			return executeTsFile(directory)
		},
		enabled,
	)
	return { ...task, editorActive }
}
