import { z } from 'zod'
import { schemaPrimitives } from '../schemaPrimitives.js'

const { handle, address, bytes32, hex, quantity, abi, jsonArgs, signature } = schemaPrimitives

const CALL_FIELDS = /** @type {const} */ (['from', 'to', 'data', 'signature', 'value', 'gasLimit', 'blockNumber'])

const file = z
	.string()
	.min(1)
	.max(1024)
	.describe('Path relative to the server working directory, for example "revert.tevm.json"')

/**
 * Zod input schemas for the revert explanation and offline replay tools.
 *
 * @example
 * ```js
 * import { replayToolSchemas } from './replayToolSchemas.js'
 *
 * replayToolSchemas.evm_run_replay.parse({ path: 'revert.tevm.json' })
 * ```
 */
export const replayToolSchemas = {
	evm_explain_revert: z
		.object({
			url: z.url().optional().describe('Public or private HTTP RPC URL. Required unless session is set.'),
			transactionHash: bytes32
				.optional()
				.describe('Mined transaction to explain. Omit to explain a call that was not sent.'),
			session: handle.optional().describe('Explain a call in this session instead of on a remote chain'),
			from: address.optional().describe('Sender of the call. Default: the zero address.'),
			to: address.optional().describe('Contract to call'),
			data: hex.optional().describe('Calldata. Alternative to signature and args.'),
			signature: signature.optional(),
			args: jsonArgs,
			value: quantity.optional().describe('Wei to send'),
			gasLimit: quantity.optional(),
			blockNumber: quantity.optional().describe('Block whose state the call uses. Default: latest.'),
			abi: abi.optional().describe('Contract ABI. Names custom errors when the contract is not verified.'),
			abiLookup: z
				.enum(['sourcify', 'none'])
				.default('sourcify')
				.describe(
					'sourcify sends the chain ID, contract addresses and unknown selectors to sourcify.dev. Sessions never look up names.',
				),
			hardfork: z
				.enum(['berlin', 'london', 'paris', 'shanghai', 'cancun', 'prague', 'osaka', 'amsterdam'])
				.optional()
				.describe('Override the detected fork'),
		})
		.strict()
		.refine((input) => Boolean(input.url) !== Boolean(input.session), {
			message: 'Provide exactly one of url or session',
		})
		.refine((input) => !(input.session && input.transactionHash), { message: 'transactionHash requires url' })
		.refine((input) => !(input.transactionHash && CALL_FIELDS.some((field) => input[field] !== undefined)), {
			message: `transactionHash already holds the call. Do not also pass ${CALL_FIELDS.join(', ')}.`,
		})
		.refine((input) => input.transactionHash || input.to || input.data || input.signature, {
			message: 'Provide transactionHash, or a call with to, or creation code in data',
		})
		.refine((input) => input.transactionHash || input.to || input.data, {
			message: 'Provide to, or creation code in data',
		}),
	evm_export_replay: z
		.object({
			replayId: z.string().regex(/^[0-9a-f]{16}$/, 'Expected the replayId from evm_explain_revert'),
			path: file,
			format: z
				.enum(['json', 'html'])
				.default('json')
				.describe(
					'json runs with evm_run_replay and tevm-mcp replay. html is one file that runs in a browser without a network.',
				),
			overwrite: z.boolean().default(false),
		})
		.strict(),
	evm_run_replay: z.object({ path: file }).strict(),
}
