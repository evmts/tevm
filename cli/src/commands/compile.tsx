import { Box, Newline, Text } from 'ink'
import { option } from 'pastel'
import { useEffect, useState } from 'react'
import zod from 'zod'
import RawOutput from '../components/RawOutput.js'
import { compileSolidity } from '../utils/compile-solidity.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'

// Add command description for help output
export const description = 'Compile Solidity smart contracts to bytecode and ABI\nExample: tevm compile --json'

export const options = zod.object({
	watch: zod
		.boolean()
		.default(false)
		.describe(
			option({
				description: 'Watch for changes',
				alias: 'w',
			}),
		),
	optimize: zod
		.boolean()
		.default(true)
		.describe(
			option({
				description: 'Enable optimizations',
				defaultValueDescription: 'true',
			}),
		),
	target: zod
		.enum(['es2015', 'es2020', 'esnext'])
		.default('es2020')
		.describe(
			option({
				description: 'Compilation target',
				defaultValueDescription: 'es2020',
			}),
		),
})

type Props = {
	options: zod.infer<typeof options>
}

type CompileState = {
	status: 'compiling' | 'done' | 'error'
	artifacts: string[]
	errors: string[]
}

/** Compile the target project and report artifacts or compiler errors. */
export default function Compile({ options }: Props) {
	const [state, setState] = useState<CompileState>({ status: 'compiling', artifacts: [], errors: [] })

	useEffect(() => {
		const compileContracts = (): void => {
			try {
				const { artifacts, errors } = compileSolidity(process.cwd(), options.optimize)
				setState({ status: errors.length ? 'error' : 'done', artifacts, errors })
			} catch (error) {
				setState({ status: 'error', artifacts: [], errors: [error instanceof Error ? error.message : String(error)] })
			}
		}

		compileContracts()

		if (!options.watch) {
			return
		}

		const interval = setInterval(() => compileContracts(), 1000)
		return () => clearInterval(interval)
	}, [options.optimize, options.watch])

	if (state.status === 'compiling') {
		return <Text>Compiling Solidity contracts...</Text>
	}

	if (state.status === 'error') {
		if (process.env['TEVM_JSON'] === 'true') {
			return <RawOutput value={formatJsonFailure('compile', new Error(state.errors.join('\n')))} exitCode={1} />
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

	if (process.env['TEVM_JSON'] === 'true') {
		return <RawOutput value={formatJsonSuccess('compile', { artifacts: state.artifacts })} />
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
