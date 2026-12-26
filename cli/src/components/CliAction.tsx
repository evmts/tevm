import { Box, Text, useApp } from 'ink'
import { useEffect } from 'react'
import RawOutput from './RawOutput.js'
import Spinner from './Spinner.js'

export interface CliActionProps {
	formattedResult?: string | undefined
	formattedError?: string | undefined
	isInteractiveLoading?: boolean
	isActionLoading?: boolean
	isInstallingDeps?: boolean
	interactiveError?: Error | null
	actionError?: Error | null
	options?: Record<string, unknown>
	actionName?: string
	targetName?: string
	successMessage?: string
	editorActive?: boolean
}

export default function CliAction({
	formattedResult,
	formattedError,
	isInteractiveLoading,
	isActionLoading,
	isInstallingDeps,
	interactiveError,
	actionError,
	targetName,
	options,
	editorActive = false,
}: CliActionProps) {
	const { exit } = useApp()
	const error = interactiveError || actionError
	const embedded = options?.['embedded'] === true
	const isJson = options?.['json'] === true && !embedded

	useEffect(() => {
		if (!error || formattedError || embedded) {
			return
		}
		process.exitCode = 1
		const timeout = setTimeout(() => exit(error), 0)
		return () => clearTimeout(timeout)
	}, [embedded, error, exit, formattedError])

	if (editorActive) {
		return null
	}

	if (isInstallingDeps || isInteractiveLoading || isActionLoading) {
		if (isJson) {
			return null
		}
		const label = isInstallingDeps
			? 'Installing dependencies...'
			: isActionLoading && targetName
				? `Processing ${targetName}...`
				: 'Processing...'
		return (
			<Box>
				<Text>
					<Spinner /> {label}
				</Text>
			</Box>
		)
	}

	if (error) {
		if (formattedError && !embedded) {
			return <RawOutput value={formattedError} exitCode={1} />
		}
		return (
			<Box>
				<Text color="red">{error.message || 'An error occurred'}</Text>
			</Box>
		)
	}

	if (formattedResult) {
		if (isJson) {
			return <RawOutput value={formattedResult} />
		}
		return (
			<Box>
				<Text>{formattedResult}</Text>
			</Box>
		)
	}

	return null
}
