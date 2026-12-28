import { existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import { Box, Newline, Text } from 'ink'
import { option } from 'pastel'
import { useEffect, useState } from 'react'
import zod from 'zod'
import RawOutput from '../components/RawOutput.js'
import { compileSolidity } from '../utils/compile-solidity.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'

export const description = 'Compile Solidity smart contracts to bytecode and ABI\nExample: tevm compile --json'

export const options = zod.object({
	watch: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Watch for changes', alias: 'w' })),
	optimize: zod
		.boolean()
		.default(true)
		.describe(option({ description: 'Enable optimizations', defaultValueDescription: 'true' })),
})

type Props = {
	options: zod.infer<typeof options>
}

type CompileState = {
	revision: number
	status: 'compiling' | 'done' | 'error'
	artifacts: string[]
	errors: string[]
}

/** Compile the target project and report artifacts or compiler errors. */
export default function Compile({ options }: Props) {
	const [state, setState] = useState<CompileState>({ revision: 0, status: 'compiling', artifacts: [], errors: [] })
	const json = process.env['TEVM_JSON'] === 'true'

	useEffect(() => {
		const publish = (next: Omit<CompileState, 'revision'>) => {
			setState((previous) => ({ ...next, revision: previous.revision + 1 }))
		}
		const compileContracts = (): void => {
			try {
				const { artifacts, errors } = compileSolidity(process.cwd(), options.optimize)
				publish({ status: errors.length ? 'error' : 'done', artifacts, errors })
			} catch (error) {
				publish({ status: 'error', artifacts: [], errors: [error instanceof Error ? error.message : String(error)] })
			}
		}

		compileContracts()
		if (!options.watch) return

		const watchDir = existsSync(join(process.cwd(), 'src')) ? join(process.cwd(), 'src') : process.cwd()
		let debounceTimer: ReturnType<typeof setTimeout> | undefined
		const watcher = watch(watchDir, { recursive: true }, (_event, filename) => {
			if (filename && !filename.endsWith('.sol')) return
			if (debounceTimer) clearTimeout(debounceTimer)
			debounceTimer = setTimeout(compileContracts, 150)
		})
		return () => {
			if (debounceTimer) clearTimeout(debounceTimer)
			watcher.close()
		}
	}, [options.optimize, options.watch])

	if (state.status === 'compiling') {
		return json ? null : <Text>Compiling Solidity contracts...</Text>
	}

	if (state.status === 'error') {
		if (json) {
			return (
				<RawOutput
					key={state.revision}
					exitOnWrite={!options.watch}
					value={formatJsonFailure('compile', new Error(state.errors.join('\n')))}
					exitCode={1}
				/>
			)
		}
		process.exitCode = 1
		return (
			<Box flexDirection="column">
				<Text color="red">Compilation failed:</Text>
				<Newline />
				{state.errors.map((error, index) => (
					<Text key={index} color="red">
						- {error}
					</Text>
				))}
			</Box>
		)
	}

	if (json) {
		return (
			<RawOutput
				key={state.revision}
				exitOnWrite={!options.watch}
				exitCode={0}
				value={formatJsonSuccess('compile', { artifacts: state.artifacts })}
			/>
		)
	}

	return (
		<Box flexDirection="column">
			<Text color="green">Compiled {state.artifacts.length} artifacts:</Text>
			<Newline />
			{state.artifacts.map((artifact) => (
				<Text key={artifact}>- {artifact}</Text>
			))}
			{options.watch && <Text dimColor>Watching for changes...</Text>}
		</Box>
	)
}
