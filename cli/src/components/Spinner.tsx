import { Text } from 'ink'
import { useEffect, useState } from 'react'

const frames = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'

/** Render a compact progress animation while a command is running. */
export default function Spinner() {
	const [frame, setFrame] = useState(0)
	useEffect(() => {
		const timer = setInterval(() => setFrame((value) => (value + 1) % frames.length), 80)
		return () => clearInterval(timer)
	}, [])
	return <Text>{frames[frame]}</Text>
}
