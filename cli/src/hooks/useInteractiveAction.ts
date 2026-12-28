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
	const project = useRef<string | undefined>(undefined)
	const mounted = useRef(false)
	const [editorActive, setEditorActive] = useState(false)
	const task = useCommandTask(
		key,
		async () => {
			if (project.current) return executeTsFile(project.current)
			const directory = await createEditorProject(actionName, options, createParams)
			if (!mounted.current) {
				cleanupProject(directory)
				throw new Error('Command closed before its editor opened')
			}
			project.current = directory
			setEditorActive(true)
			try {
				const code = await openEditor(directory)
				if (code !== 0) throw new Error(`Editor exited with code ${code}`)
			} finally {
				setEditorActive(false)
			}
			return executeTsFile(directory)
		},
		enabled,
	)
	useEffect(() => {
		mounted.current = true
		return () => {
			mounted.current = false
			if (project.current) cleanupProject(project.current)
		}
	}, [])
	return { ...task, editorActive }
}
