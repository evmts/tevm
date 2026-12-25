import { readFileSync } from 'node:fs'
import solc from 'solc'

/** Compile the experiment's own Solidity fixture. */
export function compile() {
	const input = {
		language: 'Solidity',
		sources: { 'Fixture.sol': { content: readFileSync(new URL('../contracts/Fixture.sol', import.meta.url), 'utf8') } },
		settings: {
			evmVersion: 'cancun',
			optimizer: { enabled: true, runs: 200 },
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
		},
	}
	const output = JSON.parse(solc.compile(JSON.stringify(input)))
	const errors = (output.errors ?? []).filter((/** @type {any} */ { severity }) => severity === 'error')
	if (errors.length > 0) throw new Error(errors[0].formattedMessage)
	return Object.fromEntries(
		Object.entries(output.contracts['Fixture.sol']).map(([name, { abi, evm }]) => [
			name,
			{ abi, bytecode: `0x${evm.bytecode.object}` },
		]),
	)
}
