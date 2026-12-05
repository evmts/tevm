import { relative } from 'node:path'
import { Box, Text } from 'ink'
import type { Store } from '../state/Store.js'
import Spinner from './Spinner.js'
import Table from './Table.js'

type Props = {
	store: Store
}

export const Creating: React.FC<Props> = ({ store }) => {
	return (
		<Box display="flex" flexDirection="column">
			<Table
				data={[
					{
						name: store.name,
						template: store.framework,
						path: relative(process.cwd(), store.path),
					},
				]}
			/>
			<Box>
				<Text>
					<Spinner /> Creating project...
				</Text>
			</Box>
		</Box>
	)
}
