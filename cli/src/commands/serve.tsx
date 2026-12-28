import { type AddressInfo, isIPv6 } from 'node:net'
import { Box, Text, useInput } from 'ink'
import { option } from 'pastel'
import { useEffect, useState } from 'react'
import zod from 'zod'
import ActionTab from '../components/ActionTab.js'
import HomeTab from '../components/HomeTab.js'
import LogViewer from '../components/LogViewer.js'
import RawOutput from '../components/RawOutput.js'
import Spinner from '../components/Spinner.js'
import { ServerClientContext } from '../hooks/serverClient.js'
import { useCommandTask } from '../hooks/useCommandTask.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'
import { initializeServer } from '../utils/server.js'
import Call from './call.js'
import GetAccount from './getAccount.js'
import SetAccount from './setAccount.js'

export const description =
	'Start a persistent TEVM JSON-RPC server\nExample: tevm serve --fork https://mainnet.optimism.io --port 8545'

export const options = zod.object({
	port: zod
		.number()
		.default(8545)
		.describe(option({ description: 'Port to listen on', defaultValueDescription: '8545' })),
	host: zod
		.string()
		.default('localhost')
		.describe(option({ description: 'Host to bind to', defaultValueDescription: 'localhost' })),
	fork: zod
		.string()
		.optional()
		.describe(option({ description: 'URL of network to fork' })),
	chainId: zod
		.string()
		.default('31337')
		.describe(option({ description: 'Native chain ID', defaultValueDescription: '31337 (TEVM)' })),
	forkBlockNumber: zod
		.string()
		.default('latest')
		.describe(option({ description: 'Set fork block number', defaultValueDescription: 'latest' })),
	loggingLevel: zod
		.string()
		.default('info')
		.describe(option({ description: 'Set logging level', defaultValueDescription: 'info' })),
	verbose: zod
		.boolean()
		.default(false)
		.describe(option({ description: 'Enable verbose logging of JSON-RPC requests' })),
})

type Props = {
	options: zod.infer<typeof options>
}

const TAB_NAMES = ['Home', 'Call', 'GetAccount', 'SetAccount', 'Logs'] as const

function renderTabPanel(
	activeTab: number,
	isInteractive: boolean,
	rpcUrl: string,
	boundPort: number,
	opts: Props['options'],
) {
	if (activeTab === 0) {
		return (
			<HomeTab
				host={opts.host}
				port={boundPort}
				chainId={opts.chainId}
				{...(opts.fork ? { fork: opts.fork } : {})}
				verbose={opts.verbose}
			/>
		)
	}
	if (activeTab === 1) {
		return <ActionTab actionName="Call" interactive={isInteractive} rpcUrl={rpcUrl} ActionComponent={Call} />
	}
	if (activeTab === 2) {
		return (
			<ActionTab actionName="GetAccount" interactive={isInteractive} rpcUrl={rpcUrl} ActionComponent={GetAccount} />
		)
	}
	if (activeTab === 3) {
		return (
			<ActionTab actionName="SetAccount" interactive={isInteractive} rpcUrl={rpcUrl} ActionComponent={SetAccount} />
		)
	}
	return <LogViewer interactive={isInteractive} />
}

/** Format an HTTP RPC endpoint, including brackets around IPv6 literals. */
export function formatRpcUrl(host: string, port: number) {
	return `http://${isIPv6(host) ? `[${host}]` : host}:${port}`
}

export default function Serve({ options }: Props) {
	const [activeTab, setActiveTab] = useState(0)
	const [isInteractive, setIsInteractive] = useState(false)
	const json = process.env['TEVM_JSON'] === 'true'
	const { data, isLoading, error } = useCommandTask(JSON.stringify(options), () => initializeServer(options))

	useEffect(() => {
		if (error && !json) {
			process.exitCode = 1
		}
	}, [error, json])

	useInput(
		(_, key) => {
			if (isInteractive) {
				if (key.escape) setIsInteractive(false)
				return
			}
			if ((key.shift && key.tab) || key.leftArrow) {
				setActiveTab((prev) => (prev - 1 + TAB_NAMES.length) % TAB_NAMES.length)
			} else if (key.tab || key.rightArrow) {
				setActiveTab((prev) => (prev + 1) % TAB_NAMES.length)
			} else if (key.return && activeTab > 0) {
				setIsInteractive(true)
			}
		},
		{ isActive: !json },
	)

	if (isLoading) {
		if (json) return null
		return (
			<Box>
				<Text>
					<Text color="green">
						<Spinner />
					</Text>
					{' Starting server...'}
				</Text>
			</Box>
		)
	}

	if (error) {
		if (json) return <RawOutput value={formatJsonFailure('serve', error)} exitCode={1} />
		return (
			<Box flexDirection="column">
				<Text color="red">Error starting server: {error instanceof Error ? error.message : String(error)}</Text>
			</Box>
		)
	}

	const address = data?.server.address()
	const boundPort = address && typeof address !== 'string' ? (address as AddressInfo).port : options.port
	const rpcUrl = formatRpcUrl(options.host, boundPort)

	if (json) {
		return (
			<RawOutput
				value={formatJsonSuccess('serve', {
					rpcUrl,
					port: boundPort,
					chainId: options.chainId,
					fork: options.fork ?? null,
				})}
				exitOnWrite={false}
			/>
		)
	}

	return (
		<Box flexDirection="column">
			{!isInteractive && (
				<Box marginBottom={1}>
					{TAB_NAMES.map((name, index) => (
						<Box key={name} marginRight={2}>
							<Text
								backgroundColor={activeTab === index ? 'blue' : undefined}
								color={activeTab === index ? 'white' : 'gray'}
								bold={activeTab === index}
							>
								{name}
							</Text>
						</Box>
					))}
				</Box>
			)}
			<ServerClientContext.Provider value={data?.client}>
				<Box marginTop={1}>{renderTabPanel(activeTab, isInteractive, rpcUrl, boundPort, options)}</Box>
			</ServerClientContext.Provider>
			<Box marginTop={1}>
				{isInteractive ? (
					<Text>Press Escape to return to tabs</Text>
				) : (
					<Text>
						Use Tab/Arrow keys to navigate between tabs{activeTab > 0 ? ', Enter to interact with action' : ''}
					</Text>
				)}
			</Box>
		</Box>
	)
}
