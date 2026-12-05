import { setTimeout } from 'node:timers/promises'
import { Text } from 'ink'
import { render } from 'ink-testing-library'
import { expect, it } from 'vitest'
import { useCommandTask } from './useCommandTask.js'

type Props = {
	input: string
	run: () => Promise<string>
	enabled?: boolean
}

function Command({ input, run, enabled }: Props) {
	const task = useCommandTask(input, run, enabled)
	return <Text>{task.isLoading ? 'loading' : (task.error?.message ?? task.data ?? 'idle')}</Text>
}

it('executes a stable command key once across renders', async ({ onTestFinished }) => {
	let calls = 0
	const run = async () => String(++calls)
	const cli = render(<Command input="account" run={run} />)
	onTestFinished(cli.unmount)
	await expect.poll(cli.lastFrame).toBe('1')
	cli.rerender(<Command input="account" run={async () => String(++calls)} />)
	await setTimeout(40)
	expect(cli.lastFrame()).toBe('1')
	expect(calls).toBe(1)
})

it('does not start until its command has been enabled', async ({ onTestFinished }) => {
	let calls = 0
	const run = async () => String(++calls)
	const cli = render(<Command input="account" run={run} enabled={false} />)
	onTestFinished(cli.unmount)
	await expect.poll(cli.lastFrame).toBe('idle')
	expect(calls).toBe(0)
	cli.rerender(<Command input="account" run={run} enabled />)
	await expect.poll(cli.lastFrame).toBe('1')
})

it('ignores results from a previous command after its input changes', async ({ onTestFinished }) => {
	let finishOld: ((result: string) => void) | undefined
	const previous = () =>
		new Promise<string>((resolve) => {
			finishOld = resolve
		})
	const cli = render(<Command input="old" run={previous} />)
	onTestFinished(cli.unmount)
	await expect.poll(() => finishOld).toBeTypeOf('function')
	cli.rerender(<Command input="new" run={async () => 'new result'} />)
	await expect.poll(cli.lastFrame).toBe('new result')
	finishOld?.('obsolete result')
	await setTimeout(40)
	expect(cli.lastFrame()).toBe('new result')
})

it('delivers task failures to the command renderer', async ({ onTestFinished }) => {
	const cli = render(
		<Command
			input="failure"
			run={async () => {
				throw new Error('invalid input')
			}}
		/>,
	)
	onTestFinished(cli.unmount)
	await expect.poll(cli.lastFrame).toBe('invalid input')
})
