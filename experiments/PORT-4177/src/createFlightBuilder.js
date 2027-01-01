import { decodeFunctionResult, encodeDeployData, encodeFunctionData, getAbiItem, pad } from 'viem'
import { encodeWithRefs } from './encodeWithRefs.js'
import { encodeValue, Ref } from './Ref.js'

/** Create the recorder passed to a `flight` callback. Nothing is sent while recording. */
export function createFlightBuilder() {
	/** @type {any[]} */
	const steps = []
	/** @type {Ref | undefined} */
	let defaultFrom

	/** @param {string} method @param {readonly unknown[]} [params] */
	const request = (method, params = []) => {
		steps.push({ method, params: encodeValue(params) })
		return new Ref(['ref', steps.length - 1, []])
	}
	/** @param {unknown} actual @param {unknown} expected @param {string} [message] */
	const check = (actual, expected, message) => {
		steps.push({ check: encodeValue([actual, expected]), message })
	}
	/** @param {Record<string, unknown>} transaction */
	const send = (transaction) => {
		const from = transaction['from'] ?? (defaultFrom ??= request('eth_accounts').get(0))
		const hash = request('eth_sendTransaction', [{ ...transaction, from }])
		const receipt = request('eth_getTransactionReceipt', [hash])
		check(receipt.get('status'), '0x1', 'Transaction reverted')
		return receipt
	}
	/** @param {any} params */
	const calldata = ({ abi, functionName, args = [] }) =>
		encodeWithRefs(
			args,
			/** @type {any} */ (getAbiItem({ abi, name: functionName, args }))?.inputs ?? [],
			(encodable) => encodeFunctionData({ abi, functionName, args: encodable }),
		)

	return {
		steps,
		builder: {
			/** Add any JSON-RPC request. */
			request,
			/** Fail and roll back the flight unless both values are equal JSON. */
			check,
			/** Send a transaction and require a successful receipt. */
			send,
			/** Deploy a contract. @param {any} params @returns {Ref} The contract address. */
			deploy: ({ abi = [], bytecode, args = [], ...transaction }) => {
				const inputs = abi.find((/** @type {any} */ item) => item.type === 'constructor')?.inputs ?? []
				const data = encodeWithRefs(args, inputs, (encodable) => encodeDeployData({ abi, bytecode, args: encodable }))
				return send({ ...transaction, data }).get('contractAddress')
			},
			/** Call a contract in a mined transaction. @param {any} params @returns {Ref} The receipt. */
			write: ({ address, abi, functionName, args, ...transaction }) =>
				send({ ...transaction, to: address, data: calldata({ abi, functionName, args }) }),
			/** Read a contract. @param {any} params @returns {Ref} Raw return data in the flight, decoded when returned. */
			read: ({ address, abi, functionName, args, ...transaction }) => {
				const raw = request('eth_call', [
					{ ...transaction, to: address, data: calldata({ abi, functionName, args }) },
					'latest',
				])
				return new Ref(raw.expression, (data) => decodeFunctionResult({ abi, functionName, data }))
			},
			/** Encode a value as the ABI word that a one-value read returns. @param {bigint} value */
			uint: (value) => pad(/** @type {`0x${string}`} */ (`0x${value.toString(16)}`)),
		},
	}
}
