import { Box, Text } from 'ink'

export type StepProps = {
	isActive?: boolean
	activeContent: React.ReactNode
	nonActiveContent: React.ReactNode
	name: string
	prompt: string
	color: string
	hide?: boolean
}

const DEFAULT_DESIRED_WIDTH = 16

const formatName = (name: string, desiredWidth = DEFAULT_DESIRED_WIDTH) => {
	const padding = Math.max(0, desiredWidth - name.length)
	const leftWidth = Math.floor(padding / 2)
	const rightWidth = Math.ceil(padding / 2)
	return ' '.repeat(leftWidth) + name + ' '.repeat(rightWidth)
}

export const Step: React.FC<StepProps> = ({
	hide = false,
	isActive,
	activeContent,
	nonActiveContent,
	name,
	color,
	prompt,
}) => {
	if (hide) {
		return null
	}

	return (
		<Box minHeight={3} flexDirection="column">
			<Box flexDirection="row" gap={2}>
				<Text bold color="black" backgroundColor={color}>
					{formatName(name)}
				</Text>
				<Text>{prompt}</Text>
			</Box>
			<Box paddingLeft={18}>{isActive ? activeContent : nonActiveContent}</Box>
		</Box>
	)
}
