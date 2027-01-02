import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout } from 'node:timers/promises'
import { Text } from 'ink'
import { render } from 'ink-testing-library'
import { afterEach, expect, it, vi } from 'vitest'
import CreateAccessList from '../commands/action/createAccessList.js'
import ContractFilter from '../commands/createContractEventFilter.js'
import EventFilter from '../commands/createEventFilter.js'
import GetAccount from '../commands/getAccount.js'
import SetAccount from '../commands/setAccount.js'
import { ServerClientContext } from '../hooks/serverClient.js'
import { useAction } from '../hooks/useAction.js'
import { initializeServer } from '../utils/server.js'
import ActionTab from './ActionTab.js'

afterEach(() => {
	vi.unstubAllEnvs()
})

function Command() {
	const result = useAction({
		actionName: 'getEnsName',
		options: { local: true, json: true },
		defaultValues: {},
		optionDescriptions: {},
		createParams: () => ({}),
		executeAction: async () => null,
	})
	return <Text>{result.formattedResult}</Text>
}

it('prints successful null results in the JSON envelope', async () => {
	const ui = render(<Command />)
	try {
		await vi.waitFor(() =>
			expect(JSON.parse(ui.lastFrame() || '{}')).toEqual({ command: 'get-ens-name', ok: true, result: null }),
		)
	} finally {
		ui.unmount()
	}
})

it('leaves event filters unscoped when no address is provided', async ({ onTestFinished }) => {
	vi.stubEnv('TEVM_ADDRESS', undefined)
	vi.stubEnv('TEVM_SESSION', undefined)
	const filters: unknown[] = []
	const server = createServer(async (req, res) => {
		let body = ''
		for await (const data of req) body += data
		const { id, method, params } = JSON.parse(body)
		if (method === 'eth_newFilter') filters.push(params[0])
		res.end(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'eth_chainId' ? '0x7a69' : '0x1' }))
	}).listen(0, '127.0.0.1')
	await once(server, 'listening')
	onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())))
	const rpc = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	for (const Filter of [EventFilter, ContractFilter]) {
		const count = filters.length
		const ui = render(<Filter args={[]} options={{ rpc, run: true, local: false, json: false }} />)
		try {
			await vi.waitFor(() => expect(filters).toHaveLength(count + 1))
			expect(filters[count]).not.toHaveProperty('address')
		} finally {
			ui.unmount()
		}
	}
})

it('sends only the access list fields the caller passed', async ({ onTestFinished }) => {
	for (const name of ['ACCOUNT', 'BLOCK_NUMBER', 'BLOCK_TAG', 'DATA', 'SESSION', 'VALUE']) {
		vi.stubEnv(`TEVM_${name}`, undefined)
	}
	const requests: unknown[] = []
	const server = createServer(async (req, res) => {
		let body = ''
		for await (const data of req) body += data
		const { id, method, params } = JSON.parse(body)
		if (method === 'eth_createAccessList') requests.push(params[0])
		const result = method === 'eth_createAccessList' ? { accessList: [], gasUsed: '0x5208' } : '0x7a69'
		res.end(JSON.stringify({ jsonrpc: '2.0', id, result }))
	}).listen(0, '127.0.0.1')
	await once(server, 'listening')
	onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())))
	const rpc = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	const to = '0x0000000000000000000000000000000000000123'
	const ui = render(<CreateAccessList args={[]} options={{ to, rpc, run: true, local: false, json: false }} />)
	try {
		await vi.waitFor(() => expect(requests).toHaveLength(1))
		expect(requests[0]).toEqual({ to })
	} finally {
		ui.unmount()
	}
})

it('prompts for server account fields and submits them to the live local server', async ({ onTestFinished }) => {
	const { client, server } = await initializeServer({
		host: '127.0.0.1',
		port: 0,
		chainId: '31337',
		forkBlockNumber: 'latest',
		loggingLevel: 'silent',
		verbose: false,
	})
	onTestFinished(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()))
		await client.tevmClose()
	})
	const rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	const address = '0x0000000000000000000000000000000000000123'
	vi.stubEnv('TEVM_NONCE', '7')
	vi.stubEnv('TEVM_SESSION', 'other-session')
	const edit = render(
		<ServerClientContext.Provider value={client}>
			<ActionTab actionName="SetAccount" interactive rpcUrl={rpcUrl} ActionComponent={SetAccount} />
		</ServerClientContext.Provider>,
	)
	try {
		for (const [label, value] of [
			['address', address],
			['balance', '789'],
			['nonce', ''],
			['deployedBytecode', ''],
			['stateDiff', ''],
		] as const) {
			await vi.waitFor(() => expect(edit.lastFrame()).toContain(label))
			if (value) {
				edit.stdin.write(value)
				await setTimeout(30)
			}
			edit.stdin.write('\r')
		}
		await vi.waitFor(async () =>
			expect(await client.tevmGetAccount({ address })).toMatchObject({ balance: 789n, nonce: 0n }),
		)
	} finally {
		edit.unmount()
	}
	const read = render(
		<ServerClientContext.Provider value={client}>
			<ActionTab actionName="GetAccount" interactive rpcUrl={rpcUrl} ActionComponent={GetAccount} />
		</ServerClientContext.Provider>,
	)
	try {
		await vi.waitFor(() => expect(read.lastFrame()).toContain('address'))
		read.stdin.write(address)
		await setTimeout(30)
		read.stdin.write('\r')
		await vi.waitFor(() => expect(read.lastFrame()).toContain('789'), { timeout: 3000 })
	} finally {
		read.unmount()
	}
}, 10_000)
