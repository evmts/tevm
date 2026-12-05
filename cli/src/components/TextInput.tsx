import { Text, useInput } from 'ink'
import { useState } from 'react'

type Props = {
	value: string
	placeholder: string
	onChange: (value: string) => void
	onSubmit: (value: string) => void
}

/** Edit a single wizard field with cursor movement, deletion, and paste support. */
export default function TextInput({ value, placeholder, onChange, onSubmit }: Props) {
	const [cursor, setCursor] = useState(() => Array.from(value).length)
	const characters = Array.from(value)
	const position = Math.min(characters.length, cursor)
	useInput((input, key) => {
		if (key.return) return onSubmit(value)
		if (key.leftArrow) return setCursor(Math.max(0, position - 1))
		if (key.rightArrow) return setCursor(Math.min(characters.length, position + 1))
		if (key.ctrl || key.meta) return

		const isBackspace = key.backspace || (key.delete && position === characters.length)
		const start = isBackspace ? Math.max(0, position - 1) : position
		const remove = key.delete || key.backspace ? Number(!isBackspace || position > 0) : 0
		const insert = key.delete || key.backspace ? '' : input.replace(/[\r\n]/g, '')
		if (remove === 0 && insert === '') return
		characters.splice(start, remove, insert)
		onChange(characters.join(''))
		setCursor(start + Array.from(insert).length)
	})
	const display = value ? characters : Array.from(placeholder)
	return (
		<Text dimColor={!value}>
			{display.slice(0, position).join('')}
			<Text inverse>{display[position] ?? ' '}</Text>
			{display.slice(position + 1).join('')}
		</Text>
	)
}
