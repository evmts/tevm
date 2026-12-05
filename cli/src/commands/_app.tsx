import type { AppProps } from 'pastel'
import type { ComponentType } from 'react'

/** Render the command selected by Pastel. */
export default function App({ Component, commandProps }: AppProps) {
	const Command = Component as unknown as ComponentType<Record<string, unknown>>
	return <Command {...(commandProps as Record<string, unknown>)} />
}
