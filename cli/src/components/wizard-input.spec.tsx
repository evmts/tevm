import { setTimeout } from 'node:timers/promises'
import { render } from 'ink-testing-library'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { type Item, SelectInput } from './SelectInput.js'
import TextInput from './TextInput.js'

const up = '\u001b[A'
const down = '\u001b[B'
const left = '\u001b[D'
const right = '\u001b[C'
const enter = '\r'
const backspace = '\u007f'

async function typeCharacters(input: { write: (text: string) => void }, ...characters: string[]) {
	await setTimeout(30)
	for (const character of characters) {
		input.write(character)
		await setTimeout(30)
	}
}

function EditableField({ onSubmit }: { onSubmit: (value: string) => void }) {
	const [value, setValue] = useState('ab')
	return <TextInput placeholder="name" value={value} onChange={setValue} onSubmit={onSubmit} />
}

describe('create wizard keyboard controls', () => {
	const items = [
		{ label: 'npm', value: 'npm' },
		{ label: 'pnpm (recommended)', value: 'pnpm' },
		{ label: 'yarn', value: 'yarn' },
	]

	it('starts at the recommended choice', async ({ onTestFinished }) => {
		const picked: Item[] = []
		const { stdin, unmount } = render(<SelectInput items={items} onSelect={(item) => picked.push(item)} />)
		onTestFinished(unmount)
		await typeCharacters(stdin, enter)
		expect(picked).toEqual([items[1]])
	})

	it('wraps the selection in both directions and submits only on Enter', async ({ onTestFinished }) => {
		const picked: Item[] = []
		const { stdin, unmount } = render(<SelectInput items={items} onSelect={(item) => picked.push(item)} />)
		onTestFinished(unmount)
		await typeCharacters(stdin, up, up)
		expect(picked).toEqual([])
		await typeCharacters(stdin, enter, down, enter)
		expect(picked).toEqual([items[2], items[0]])
	})

	it('moves with j and k and picks a numbered choice immediately', async ({ onTestFinished }) => {
		const picked: Item[] = []
		const { stdin, unmount } = render(<SelectInput items={items} onSelect={(item) => picked.push(item)} />)
		onTestFinished(unmount)
		await typeCharacters(stdin, 'j', enter, 'k', enter, '0', '4')
		expect(picked).toEqual([items[2], items[1]])
		await typeCharacters(stdin, '1', '3')
		expect(picked).toEqual([items[2], items[1], items[0], items[2]])
	})

	it('allows insertion, cursor movement, deletion and submission', async ({ onTestFinished }) => {
		const submitted: string[] = []
		const { stdin, unmount } = render(<EditableField onSubmit={(text) => submitted.push(text)} />)
		onTestFinished(unmount)
		await typeCharacters(stdin, left, 'c', right, backspace, enter)
		expect(submitted).toEqual(['ac'])
	})
})
