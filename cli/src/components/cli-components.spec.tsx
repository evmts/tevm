import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Text } from 'ink'
import { render } from 'ink-testing-library'
import { describe, expect, it } from 'vitest'
import { useLogStore } from '../stores/logStore.js'
import { compileSolidity, compileSoliditySource } from '../utils/compile-solidity.js'
import { normalizeGlobalOptions } from '../utils/global-options.js'
import { initializeServer, parseForkBlock, resolveServerChain } from '../utils/server.js'
import { matchWildcard, solidityFiles } from '../utils/solidity-files.js'
import ActionTab from './ActionTab.js'
import CliAction from './CliAction.js'
import { Step } from './Step.js'
import Table from './Table.js'

const DummyAction = ({ options }: { options: Record<string, unknown>; args: unknown[] }) => (
	<Text>{`embedded=${String(options['embedded'])} json=${String(options['json'])}`}</Text>
)

describe('CLI Ink components, server lifecycle, and Solidity hardening', () => {
	it('suppresses spinner output in CliAction during --json loading and avoids exit in embedded mode', () => {
		const jsonLoading = render(<CliAction isActionLoading options={{ json: true }} targetName="block" />)
		expect(jsonLoading.lastFrame()).toBe('')
		jsonLoading.unmount()

		const originalExitCode = process.exitCode
		const embeddedErr = render(
			<CliAction actionError={new Error('embedded failure')} options={{ embedded: true, json: false }} />,
		)
		expect(embeddedErr.lastFrame()).toContain('embedded failure')
		expect(process.exitCode).toBe(originalExitCode)
		embeddedErr.unmount()
	})

	it('renders ActionTab safely in non-interactive and interactive embedded modes', () => {
		const idle = render(
			<ActionTab actionName="Call" interactive={false} rpcUrl="http://127.0.0.1:8545" ActionComponent={DummyAction} />,
		)
		expect(idle.lastFrame()).toContain('Call Action')
		idle.unmount()

		const active = render(
			<ActionTab actionName="Call" interactive rpcUrl="http://127.0.0.1:8545" ActionComponent={DummyAction} />,
		)
		expect(active.lastFrame()).toContain('embedded=true json=false')
		active.unmount()
	})

	it('handles long names (>16 chars) in Step and ragged rows in Table without crashing', () => {
		const step = render(
			<Step
				name="VeryLongStepTitleOverSixteenChars"
				prompt="Choose option"
				color="cyan"
				isActive
				activeContent={<Text>Active</Text>}
				nonActiveContent={<Text>Inactive</Text>}
			/>,
		)
		expect(step.lastFrame()).toContain('VeryLongStepTitleOverSixteenChars')
		step.unmount()

		const table = render(<Table data={[{ colA: 'one', colB: 'two' }, { colA: 'three' }]} />)
		expect(table.lastFrame()).toContain('three')
		table.unmount()
	})

	it('formats Error instances and BigInt values cleanly in logStore', () => {
		const store = useLogStore.getState()
		store.clearLogs()
		store.addLog('error', new Error('RPC timeout'))
		store.addLog('response', { balance: 1000n })
		const logs = useLogStore.getState().logs
		expect(logs[0]?.content).toContain('RPC timeout')
		expect(logs[0]?.content).not.toBe('{}')
		expect(logs[1]?.content).toContain('"1000"')
		store.clearLogs()
	})

	it('stops stripping global flags after -- end-of-options delimiter', () => {
		const res = normalizeGlobalOptions(['node', 'tevm', 'call', '--json', '--', '--session', 'literal'])
		expect(res.json).toBe(true)
		expect(res.argv).toEqual(['node', 'tevm', 'call', '--', '--session', 'literal'])
	})

	it('rejects blank forkBlock/chainId, handles EADDRINUSE cleanly, and detaches signal listeners on close (CLI-05)', async () => {
		expect(() => parseForkBlock('')).toThrow(/non-negative safe integer/)
		expect(() => parseForkBlock('   ')).toThrow(/non-negative safe integer/)
		expect(() => resolveServerChain('')).toThrow(/unsigned safe integer/)
		expect(() => resolveServerChain('   ')).toThrow(/unsigned safe integer/)

		const beforeSigint = process.listenerCount('SIGINT')
		const first = await initializeServer({
			port: 0,
			host: '127.0.0.1',
			chainId: '31337',
			forkBlockNumber: 'latest',
			loggingLevel: 'silent',
			verbose: false,
		})
		const { port } = first.server.address() as AddressInfo

		// Attempting to bind the same port must reject cleanly instead of crashing unhandled
		await expect(
			initializeServer({
				port,
				host: '127.0.0.1',
				chainId: '31337',
				forkBlockNumber: 'latest',
				loggingLevel: 'silent',
				verbose: false,
			}),
		).rejects.toThrow()

		await new Promise<void>((resolve) => {
			first.server.close(() => resolve())
			first.server.closeAllConnections?.()
		})
		await first.client.tevmClose()
		expect(process.listenerCount('SIGINT')).toBe(beforeSigint)
	}, 20_000)

	it('matches wildcards in linear time, skips dangling symlinks, disambiguates colliding artifacts, and prefers deployable contract (CLI-11)', ({
		onTestFinished,
	}) => {
		// ReDoS adversarial wildcard must finish instantaneously
		const start = performance.now()
		expect(matchWildcard('a'.repeat(5_000), '*a*a*a*a*a*a*b*')).toBe(false)
		expect(performance.now() - start).toBeLessThan(100)

		const dir = mkdtempSync(path.join(tmpdir(), 'tevm-sol-hardening-'))
		onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
		mkdirSync(path.join(dir, 'src', 'a'), { recursive: true })
		mkdirSync(path.join(dir, 'src', 'b'), { recursive: true })
		writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ private: true }))

		// Dangling symlink must not crash solidityFiles()
		symlinkSync(path.join(dir, 'does-not-exist.sol'), path.join(dir, 'src', 'Broken.sol'))
		writeFileSync(
			path.join(dir, 'src', 'a', 'Dup.sol'),
			'pragma solidity ^0.8.20; contract Dup { uint256 public a = 1; }',
		)
		writeFileSync(
			path.join(dir, 'src', 'b', 'Dup.sol'),
			'pragma solidity ^0.8.20; contract Dup { uint256 public b = 2; }',
		)
		expect(solidityFiles(dir, ['src/**/*.sol'])).toEqual([
			path.join('src', 'a', 'Dup.sol'),
			path.join('src', 'b', 'Dup.sol'),
		])

		// Install solc symlink from cli/node_modules
		const solcTarget = path.join(dir, 'node_modules', 'solc')
		mkdirSync(path.dirname(solcTarget), { recursive: true })
		symlinkSync(fileURLToPath(new URL('../../node_modules/solc', import.meta.url)), solcTarget, 'junction')

		// Colliding contract names across two files must write two distinct artifacts
		const compiled = compileSolidity(dir, false)
		expect(compiled.errors).toEqual([])
		expect(compiled.artifacts).toHaveLength(2)
		expect(new Set(compiled.artifacts).size).toBe(2)

		// compileSoliditySource with interface declared before concrete contract + relative import
		writeFileSync(
			path.join(dir, 'src', 'IBase.sol'),
			'pragma solidity ^0.8.20; interface IBase { function ping() external pure returns (uint256); }',
		)
		const implPath = path.join(dir, 'src', 'Impl.sol')
		writeFileSync(
			implPath,
			'pragma solidity ^0.8.20; import "./IBase.sol"; interface IExtra { function x() external; } contract Impl is IBase { function ping() external pure returns (uint256) { return 7; } }',
		)
		const single = compileSoliditySource(dir, implPath)
		expect(single.contractName).toBe('Impl')
		expect(single.bytecode.length).toBeGreaterThan(2)
	}, 30_000)
})
