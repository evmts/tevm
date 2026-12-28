import { Box, Text } from 'ink'
import { useState } from 'react'
import { isAddress } from 'viem'
import TextInput from './TextInput.js'

type ActionTabProps<TProps extends { options: Record<string, unknown>; args: unknown[] }> = {
	actionName: string
	interactive: boolean
	rpcUrl: string
	ActionComponent: React.ComponentType<TProps>
}

function ActionTab<TProps extends { options: Record<string, unknown>; args: unknown[] }>({
	actionName,
	interactive,
	rpcUrl,
	ActionComponent,
}: ActionTabProps<TProps>) {
	if (!interactive) {
		return (
			<Box flexDirection="column">
				<Text bold>{actionName} Action</Text>
				<Text>Press Enter to use this action interactively</Text>
			</Box>
		)
	}

	return (
		<InteractiveAction key={actionName} actionName={actionName} rpcUrl={rpcUrl} ActionComponent={ActionComponent} />
	)
}

function InteractiveAction<TProps extends { options: Record<string, unknown>; args: unknown[] }>({
	actionName,
	rpcUrl,
	ActionComponent,
}: Omit<ActionTabProps<TProps>, 'interactive'>) {
	const [values, setValues] = useState<Record<string, string>>({})
	const [draft, setDraft] = useState('')
	const [error, setError] = useState('')
	const fields =
		actionName === 'SetAccount'
			? ['address', 'balance', 'nonce', 'deployedBytecode', 'stateDiff']
			: actionName === 'GetAccount'
				? ['address']
				: []
	const field = fields.find((name) => !(name in values))
	if (field) {
		return (
			<Box flexDirection="column">
				<Text bold>{actionName} Action</Text>
				<Text>
					Enter {field}
					{field === 'address' ? '' : ' (blank to skip)'}, then press Enter
				</Text>
				<TextInput
					key={field}
					value={draft}
					placeholder=""
					onChange={setDraft}
					onSubmit={(value) => {
						if (field === 'address' && !isAddress(value.trim())) {
							setError('Enter a valid address')
							return
						}
						setError('')
						setValues((current) => ({ ...current, [field]: value.trim() }))
						setDraft('')
					}}
				/>
				{error && <Text color="red">{error}</Text>}
			</Box>
		)
	}

	const interactiveProps = {
		options: {
			...Object.fromEntries(Object.entries(values).filter(([, value]) => value.length > 0)),
			embedded: true,
			run: true,
			rpc: rpcUrl,
			json: false,
		},
		args: [],
	} as unknown as TProps

	return <ActionComponent {...interactiveProps} />
}

export default ActionTab
