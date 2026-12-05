import { Box, Text, useInput } from 'ink'
import { useState } from 'react'

/** One selectable item in the create wizard. */
export type Item = {
	key?: string
	label: string
	value: string
}

type Props = {
	items: Item[]
	onSelect: (item: Item) => void
}

/** Render a wrapping keyboard-driven menu, starting at the recommended item. */
export function SelectInput({ items, onSelect }: Props) {
	const [selected, setSelected] = useState(() =>
		Math.max(
			0,
			items.findIndex((item) => item.label.includes('(recommended)')),
		),
	)
	useInput((input, key) => {
		if (!items.length) return
		if (key.upArrow || input === 'k') setSelected((index) => (index + items.length - 1) % items.length)
		if (key.downArrow || input === 'j') setSelected((index) => (index + 1) % items.length)
		const index = key.return ? selected : /^[1-9]$/.test(input) ? Number(input) - 1 : -1
		const item = items[index]
		if (item) onSelect(item)
	})
	return (
		<Box flexDirection="column">
			{items.map((item, index) => (
				<Text key={item.key ?? item.value} color={index === selected ? '#A4DDED' : 'white'}>
					{index === selected ? '❯ ' : '  '}
					{item.label}
				</Text>
			))}
		</Box>
	)
}
