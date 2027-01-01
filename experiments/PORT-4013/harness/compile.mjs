import { readFile } from 'node:fs/promises'
import solc from 'solc'

/** Compile the workload contracts with a pinned compiler and return `{ Name: { abi, bytecode } }`. */
export async function compile() {
	const content = await readFile(new URL('../contracts/Workloads.sol', import.meta.url), 'utf8')
	const input = {
		language: 'Solidity',
		sources: { 'Workloads.sol': { content } },
		settings: {
			optimizer: { enabled: true, runs: 200 },
			evmVersion: 'cancun',
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
		},
	}
	const output = JSON.parse(solc.compile(JSON.stringify(input)))
	const errors = (output.errors ?? []).filter((e) => e.severity === 'error')
	if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'))
	return Object.fromEntries(
		Object.entries(output.contracts['Workloads.sol']).map(([name, c]) => [
			name,
			{ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` },
		]),
	)
}
