import { z } from 'zod'
import { agentToolSchemas } from './agentToolSchemas.js'
import { replayToolSchemas } from './replay/replayToolSchemas.js'
import { schemaPrimitives } from './schemaPrimitives.js'

const { handle, address, bytes32, hex, storageWord, quantity, abi, jsonArgs, signature, contractTarget } =
	schemaPrimitives
const maxSafeBlock = BigInt(Number.MAX_SAFE_INTEGER)

const remapping = z
	.string()
	.regex(/^(?:[^:=\s]+:)?[^=\s]+=\S*$/, 'Expected a remapping such as "@oz/=lib/openzeppelin-contracts/"')

/**
 * Runtime Zod schemas for every exposed MCP tool.
 *
 * @type {Record<string, z.ZodType>}
 *
 * @example
 * ```js
 * import { toolSchemas } from '@tevm/mcp'
 *
 * const input = toolSchemas.evm_mine.parse({ session: crypto.randomUUID() })
 * console.log(input.blockCount)
 * ```
 */
export const toolSchemas = {
	...replayToolSchemas,
	evm_create_session: z.object({}).strict(),
	evm_fork_chain: z
		.object({
			url: z
				.string()
				.url()
				.refine(
					(raw) => {
						try {
							const parsed = new URL(raw)
							return (
								(parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
							)
						} catch {
							return false
						}
					},
					{ message: 'Fork URL must use http or https without credentials' },
				),
			blockNumber: quantity
				.refine((value) => BigInt(value) <= maxSafeBlock, `Expected blockNumber <= ${Number.MAX_SAFE_INTEGER}`)
				.optional(),
			chain: z.enum(['auto', 'mainnet', 'optimism', 'base']).default('auto'),
		})
		.strict(),
	evm_close_session: z.object({ session: handle }).strict(),
	evm_call_contract: z
		.object(contractTarget)
		.strict()
		.refine((input) => input.abi || input.signature, { message: 'Provide abi or signature' }),
	evm_send_transaction: z
		.object(contractTarget)
		.strict()
		.refine((input) => input.abi || input.signature, { message: 'Provide abi or signature' }),
	evm_deploy_contract: z
		.object({
			session: handle,
			bytecode: hex.optional(),
			source: z.string().min(1).optional(),
			contractName: z.string().min(1).optional(),
			abi: abi.optional(),
			args: jsonArgs,
			from: address.optional(),
			gasLimit: quantity.optional(),
			optimize: z.boolean().default(true),
		})
		.strict()
		.refine((input) => input.bytecode || input.source, { message: 'Provide bytecode or Solidity source' }),
	evm_get_account: z
		.object({
			session: handle,
			address,
			storageSlot: storageWord.optional(),
			includeCachedStorage: z.boolean().default(false),
		})
		.strict(),
	evm_set_account: z
		.object({
			session: handle,
			address,
			balance: quantity.optional(),
			nonce: quantity.optional(),
			code: hex.optional(),
			storage: z.record(storageWord, storageWord).optional(),
		})
		.strict()
		.refine(
			(input) =>
				input.balance !== undefined ||
				input.nonce !== undefined ||
				input.code !== undefined ||
				(input.storage !== undefined && Object.keys(input.storage).length > 0),
			{
				message: 'Provide at least one state field to write',
			},
		),
	evm_mine: z
		.object({
			session: handle,
			blockCount: z.number().int().min(1).max(100).default(1),
			intervalSeconds: z.number().int().min(0).max(86400).optional(),
		})
		.strict(),
	evm_get_block: z
		.object({
			session: handle,
			blockNumber: quantity.optional(),
			blockHash: bytes32.optional(),
			includeTransactions: z.boolean().default(false),
		})
		.strict()
		.refine((input) => !(input.blockNumber && input.blockHash), {
			message: 'Provide only one of blockNumber or blockHash',
		}),
	evm_get_transaction_receipt: z.object({ session: handle, transactionHash: bytes32 }).strict(),
	evm_get_txpool: z.object({ session: handle }).strict(),
	evm_trace_call: z
		.object({
			session: handle,
			address,
			data: hex.optional(),
			abi: abi.optional(),
			signature: signature.optional(),
			functionName: z.string().min(1).optional(),
			args: jsonArgs,
			from: address.optional(),
			value: quantity.optional(),
			gasLimit: quantity.optional(),
			maxSteps: z.number().int().min(10).max(2000).default(200),
			tracer: z
				.enum(['structLogger', 'callTracer', 'prestateTracer'])
				.default('structLogger')
				.describe('structLogger returns bounded opcode steps; callTracer a call tree; prestateTracer touched state'),
			diffMode: z
				.boolean()
				.default(false)
				.describe('With prestateTracer, return pre and post state of changed accounts'),
		})
		.strict()
		.refine((input) => input.data || input.abi || input.signature, {
			message: 'Provide data, abi, or signature',
		}),
	evm_compile_solidity: z
		.object({
			source: z.string().min(1).optional().describe('One Solidity file, compiled as Contract.sol'),
			sources: z
				.record(z.string().min(1), z.string())
				.optional()
				.describe('Multi-file sources keyed by source unit path, for example {"src/Token.sol": "..."}'),
			contractName: z.string().min(1).optional().describe('Contract name, or "path/File.sol:Name"'),
			optimize: z.boolean().default(true),
			remappings: z.array(remapping).optional().describe('Import remappings applied after foundry.toml'),
			projectRoot: z
				.string()
				.min(1)
				.optional()
				.describe(
					"Absolute project directory inside the server's working directory or allowedProjectRoots. Only .sol imports inside it resolve.",
				),
		})
		.strict()
		.refine((input) => input.source !== undefined || (input.sources && Object.keys(input.sources).length > 0), {
			message: 'Provide source or sources',
		}),
	...agentToolSchemas,
}
