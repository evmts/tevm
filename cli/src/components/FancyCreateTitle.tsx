import { Text } from 'ink'

/** Display the create wizard's title and current progress. */
export function FancyCreateTitle({ loading = false }: { loading?: boolean }) {
	return (
		<Text bold color="#B19CD9">
			{loading ? 'Tevm Creating…' : 'Tevm Create'}
		</Text>
	)
}
