import { createMemoryClient } from '@tevm/memory-client'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { encodeDeployData } from 'viem'

const solc = createRequire(import.meta.url)('solc')

/** Compiles `{path: source}` with solc-js. */
export function compile(sources, { runs = 200, optimize = true, viaIR = false, resolve } = {}) {
	const input = {
		language: 'Solidity',
		sources: Object.fromEntries(Object.entries(sources).map(([path, content]) => [path, { content }])),
		settings: {
			viaIR,
			evmVersion: 'cancun',
			optimizer: { enabled: optimize, runs },
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'storageLayout'] } },
		},
	}
	const out = JSON.parse(solc.compile(JSON.stringify(input), resolve && { import: resolve }))
	const errors = (out.errors ?? []).filter((e) => e.severity === 'error')
	if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'))
	const contracts = {}
	for (const file of Object.values(out.contracts))
		for (const [name, c] of Object.entries(file))
			contracts[name] = { name, abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, storageLayout: c.storageLayout }
	return contracts
}

export const scenarioSource = () => ({
	'Scenarios.sol': readFileSync(new URL('../contracts/Scenarios.sol', import.meta.url), 'utf8'),
})

/** A fresh in-process chain, through the real TEVM client. */
export async function openChain() {
	const client = createMemoryClient()
	await client.tevmReady?.()
	const accounts = await client.request({ method: 'eth_accounts' })
	const request = (method, params = []) => client.request({ method, params })
	const send = async (tx) => {
		const hash = await request('eth_sendTransaction', [{ from: accounts[0], gas: '0x989680', ...tx }])
		let receipt = await request('eth_getTransactionReceipt', [hash])
		if (!receipt) {
			await request('evm_mine')
			receipt = await request('eth_getTransactionReceipt', [hash])
		}
		return receipt
	}
	const deploy = async (artifact, args = [], tx = {}) => {
		const receipt = await send({
			data: encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args }),
			...tx,
		})
		if (receipt?.status !== '0x1') throw new Error(`deploy ${artifact.name} failed`)
		return receipt.contractAddress
	}
	return { client, accounts, request, send, deploy }
}

/**
 * Independent oracle: writes a remedy into the real state and mines a real transaction, without any override.
 * @returns {Promise<boolean>} whether the mined transaction succeeded.
 */
export async function mined(chain, call, edits) {
	const { request } = chain
	const id = await request('evm_snapshot')
	try {
		const tx = { from: chain.accounts[0], gas: '0x989680', ...call }
		for (const { leaf, value } of edits) {
			const word = value.toString(16).padStart(64, '0')
			if (leaf.kind === 'calldata')
				tx.data = tx.data.slice(0, 2 + leaf.offset * 2) + word + tx.data.slice(66 + leaf.offset * 2)
			else if (leaf.kind === 'storage') await request('anvil_setStorageAt', [leaf.address, leaf.slot, `0x${word}`])
			else if (leaf.kind === 'balance') await request('anvil_setBalance', [leaf.address, `0x${value.toString(16)}`])
			else if (leaf.kind === 'value') tx.value = `0x${value.toString(16)}`
			else if (leaf.kind === 'gas') tx.gas = `0x${value.toString(16)}`
			else if (leaf.kind === 'timestamp') await request('evm_setNextBlockTimestamp', [`0x${value.toString(16)}`])
			else if (leaf.kind === 'caller') tx.from = `0x${word.slice(-40)}`
			else throw new Error(`oracle cannot apply ${leaf.kind}`)
		}
		if (!chain.accounts.includes(tx.from)) {
			await request('anvil_impersonateAccount', [tx.from])
			if (tx.from !== chain.accounts[0]) await request('anvil_setBalance', [tx.from, '0xde0b6b3a7640000'])
		}
		const hash = await request('eth_sendTransaction', [tx])
		let receipt = await request('eth_getTransactionReceipt', [hash])
		if (!receipt) {
			await request('evm_mine')
			receipt = await request('eth_getTransactionReceipt', [hash])
		}
		return receipt?.status === '0x1'
	} catch (error) {
		if (/revert|out of gas|intrinsic/i.test(`${error.details} ${error.message}`)) return false
		throw error
	} finally {
		// biome-ignore lint/correctness/noUnsafeFinally: later cases would be judged on the wrong state.
		if ((await request('evm_revert', [id])) !== true) throw new Error('oracle could not restore')
	}
}
