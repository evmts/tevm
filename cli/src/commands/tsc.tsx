import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { Box, Text } from 'ink'
import { option } from 'pastel'
import { useEffect, useRef, useState } from 'react'
import zod from 'zod'
import RawOutput from '../components/RawOutput.js'
import Spinner from '../components/Spinner.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'
import { resolveProjectTsc } from '../utils/project-tool.js'

const MAX_RETAINED_CHUNKS = 500

export const description =
	"Compile TypeScript with TEVM's plugin\nExample: tevm tsc --project ./tsconfig.json --check --json"

export const options = zod.object({
	watch: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Watch for changes', alias: 'w' })),
	project: zod
		.string()
		.optional()
		.describe(option({ description: 'Path to tsconfig.json' })),
	check: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Type-check without emitting outputs', alias: 'n' })),
})

type Props = {
	options: zod.infer<typeof options>
}

type TscState = {
	status: 'running' | 'done' | 'error'
	lines: string[]
	exitCode?: number
}

function buildTscArgs(opts: Props['options']): string[] {
	const args: string[] = []
	if (opts.project) args.push('--project', opts.project)
	if (opts.watch) args.push('--watch')
	if (opts.check) args.push('--noEmit')
	return args
}

export default function Tsc({ options }: Props) {
	const json = process.env['TEVM_JSON'] === 'true'
	const [state, setState] = useState<TscState>({ status: 'running', lines: [] })
	const processRef = useRef<ChildProcessWithoutNullStreams | null>(null)

	useEffect(() => {
		let tscPath: string
		try {
			tscPath = resolveProjectTsc(process.cwd(), options.project)
		} catch (error) {
			process.exitCode = 1
			setState({ status: 'error', lines: [error instanceof Error ? error.message : String(error)], exitCode: 1 })
			return
		}
		const child = spawn(process.execPath, [tscPath, ...buildTscArgs(options)])
		processRef.current = child

		const appendOutput = (data: Buffer) => {
			const text = data.toString()
			if (text.length === 0) return
			setState((current) => {
				const nextLines = [...current.lines, text]
				return {
					...current,
					lines: nextLines.length > MAX_RETAINED_CHUNKS ? nextLines.slice(-MAX_RETAINED_CHUNKS) : nextLines,
				}
			})
		}

		child.stdout.on('data', appendOutput)
		child.stderr.on('data', appendOutput)
		child.once('error', (error: Error) => {
			process.exitCode = 1
			setState((current) => ({ status: 'error', lines: [...current.lines, error.message], exitCode: 1 }))
		})
		child.once('close', (code: number | null) => {
			const exitCode = code ?? 1
			if (exitCode !== 0) process.exitCode = exitCode
			setState((current) => ({ status: exitCode === 0 ? 'done' : 'error', lines: current.lines, exitCode }))
		})

		return () => {
			processRef.current?.kill()
			processRef.current = null
		}
	}, [options.check, options.project, options.watch])

	const output = state.lines.join('').trim()

	if (state.status === 'running') {
		if (json) return null
		return (
			<Box flexDirection="column">
				<Text>
					<Spinner /> Running TypeScript compiler...
				</Text>
				{output ? <Text>{output}</Text> : null}
			</Box>
		)
	}

	if (json) {
		return state.status === 'done' ? (
			<RawOutput value={formatJsonSuccess('tsc', { exitCode: state.exitCode ?? 0, output })} />
		) : (
			<RawOutput
				value={formatJsonFailure('tsc', new Error(output || `TypeScript exited with ${state.exitCode ?? 1}`))}
				exitCode={state.exitCode ?? 1}
			/>
		)
	}

	return (
		<Box flexDirection="column">
			{output ? <Text>{output}</Text> : null}
			<Text color={state.status === 'done' ? 'green' : 'red'}>
				TypeScript compiler {state.status === 'done' ? 'completed' : `failed with exit code ${state.exitCode ?? 1}`}
			</Text>
		</Box>
	)
}
