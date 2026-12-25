import { readFileSync } from 'node:fs'
import solc from 'solc'

/** Compile the fixtures with the solc JavaScript build. */
export const compileFixtures = () => {
	const input = {
		language: 'Solidity',
		sources: { 'System.sol': { content: readFileSync(new URL('./System.sol', import.meta.url), 'utf8') } },
		settings: {
			optimizer: { enabled: true, runs: 200 },
			evmVersion: 'cancun',
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
		},
	}
	const output = JSON.parse(solc.compile(JSON.stringify(input)))
	const errors = (output.errors ?? []).filter((e) => e.severity === 'error')
	if (errors.length > 0) throw new Error(errors.map((e) => e.formattedMessage).join('\n'))
	return Object.fromEntries(
		Object.entries(output.contracts['System.sol']).map(([name, { abi, evm }]) => [
			name,
			{ abi, bytecode: `0x${evm.bytecode.object}`, deployedBytecode: `0x${evm.deployedBytecode.object}` },
		]),
	)
}
