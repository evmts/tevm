import { Box, Newline, Text } from 'ink'
import { argument, option } from 'pastel'
import { useEffect, useState } from 'react'
import zod from 'zod'
import RawOutput from '../components/RawOutput.js'
import Spinner from '../components/Spinner.js'
import { generateSolidity } from '../utils/generate-solidity.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'

export const description =
	'Generate strongly typed TypeScript from Solidity\nExample: tevm generate contract Counter --dir .'

export const args = zod.tuple([
	zod.enum(['contract', 'test', 'script', 'all']).describe(
		argument({
			name: 'type',
			description: 'Type of file to generate (contract: generates TS types from .sol files)',
		}),
	),
	zod
		.string()
		.optional()
		.describe(
			argument({
				name: 'name',
				description: 'Name of the file or glob pattern',
			}),
		),
])

export const options = zod.object({
	force: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Overwrite existing files', alias: 'f' })),
	dir: zod
		.string()
		.default(process.cwd())
		.describe(option({ description: 'Working directory (defaults to current directory)', alias: 'd' })),
	include: zod
		.string()
		.default('src/**/*.sol')
		.describe(option({ description: 'Glob pattern(s) for Solidity files, comma-separated', alias: 'i' })),
	output: zod
		.string()
		.optional()
		.describe(option({ description: 'Custom output directory for generated files', alias: 'o' })),
	verbose: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Show verbose output', alias: 'v' })),
})

type Props = {
	args: zod.infer<typeof args>
	options: zod.infer<typeof options>
}

type GenerateResult = { success: boolean; files: string[]; errors: string[] }

function renderHumanResult(result: GenerateResult) {
	if (!result.success) process.exitCode = 1
	return (
		<Box flexDirection="column">
			{result.success ? (
				<>
					<Text color="green">Successfully generated {result.files.length} files:</Text>
					<Newline />
					{result.files.map((file) => (
						<Text key={file}>- {file}</Text>
					))}
				</>
			) : (
				<>
					<Text color="red">Generation failed with errors:</Text>
					<Newline />
					{result.errors.map((error, index) => (
						<Text key={index} color="red">
							- {error}
						</Text>
					))}
				</>
			)}
			{result.files.length > 0 && result.errors.length > 0 && (
				<>
					<Newline />
					<Text color="yellow">Completed with warnings:</Text>
					<Newline />
					{result.errors.map((error, index) => (
						<Text key={index} color="yellow">
							- {error}
						</Text>
					))}
				</>
			)}
		</Box>
	)
}

/** Generate typed Solidity modules in the target project. */
export default function Generate({ args, options }: Props) {
	const [type, name] = args
	const json = process.env['TEVM_JSON'] === 'true'
	const [isGenerating, setIsGenerating] = useState(true)
	const [currentTask, setCurrentTask] = useState<string>('')
	const [result, setResult] = useState<GenerateResult>({ success: false, files: [], errors: [] })

	useEffect(() => {
		const requested =
			type === 'contract' || type === 'all'
				? generateSolidity(options, name, setCurrentTask)
				: Promise.reject(new Error(`${type === 'test' ? 'Test' : 'Script'} generation is not implemented yet`))
		void requested
			.then(setResult, (error: unknown) =>
				setResult({
					success: false,
					files: [],
					errors: [error instanceof Error ? error.message : String(error)],
				}),
			)
			.finally(() => {
				setIsGenerating(false)
				setCurrentTask('')
			})
	}, [name, options, type])

	if (isGenerating) {
		if (json) return null
		return (
			<Box flexDirection="column">
				<Box>
					<Text color="green">
						<Spinner />
					</Text>
					<Text>
						{' '}
						Generating {type} {name ? `"${name}"` : 'files'}
						{options.force ? ' (force)' : ''}
					</Text>
				</Box>
				{currentTask && (
					<Box marginTop={1}>
						<Text dimColor>{currentTask}</Text>
					</Box>
				)}
			</Box>
		)
	}

	if (json) {
		return result.success ? (
			<RawOutput value={formatJsonSuccess('generate', { files: result.files, warnings: result.errors })} />
		) : (
			<RawOutput value={formatJsonFailure('generate', new Error(result.errors.join('\n')))} exitCode={1} />
		)
	}

	return renderHumanResult(result)
}
