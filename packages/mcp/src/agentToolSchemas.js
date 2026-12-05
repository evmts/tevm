import { z } from 'zod'
import { schemaPrimitives } from './schemaPrimitives.js'

const { handle, address, hex, quantity, abi, jsonArgs, signature } = schemaPrimitives

const bundleCall = z
	.object({
		to: address.optional().describe('Target contract or account. Omit with data to deploy creation code.'),
		from: address.optional().describe('Sender. Impersonated for the simulation. Defaults to the first dev account.'),
		data: hex.optional().describe('Raw calldata or creation code. Overrides abi and signature.'),
		abi: abi.optional(),
		signature: signature.optional(),
		functionName: z.string().min(1).optional(),
		args: jsonArgs,
		value: quantity.optional().describe('Wei to send'),
		gasLimit: quantity.optional(),
	})
	.strict()
	.refine((call) => call.data || call.abi || call.signature, { message: 'Provide data, abi, or signature' })
	.refine((call) => call.to || call.data, { message: 'Provide to, or data with creation code to deploy' })

/**
 * Zod schemas for state-branching and agent cheatcode tools: impersonation, snapshots, ERC-20 deals, and bundles.
 *
 * @type {Record<string, z.ZodType>}
 *
 * @example
 * ```js
 * import { agentToolSchemas } from './agentToolSchemas.js'
 *
 * agentToolSchemas.evm_snapshot.parse({ session: crypto.randomUUID() })
 * ```
 */
export const agentToolSchemas = {
	evm_impersonate: z
		.object({
			session: handle,
			address,
			action: z.enum(['start', 'stop']).default('start').describe('start or stop impersonating the address'),
		})
		.strict(),
	evm_snapshot: z.object({ session: handle }).strict(),
	evm_revert: z
		.object({
			session: handle,
			snapshotId: z
				.string()
				.regex(/^0x[0-9a-fA-F]{1,16}$/, 'Expected a 64-bit hex snapshot id such as 0x1')
				.describe('Snapshot id returned by evm_snapshot'),
		})
		.strict(),
	evm_deal_erc20: z
		.object({
			session: handle,
			token: address.describe('ERC-20 token contract'),
			holder: address.describe('Account whose balance is set'),
			amount: quantity.describe('New balance in the token base unit'),
			slot: quantity.optional().describe('Base slot of the balances mapping. Skips discovery.'),
		})
		.strict(),
	evm_simulate_bundle: z
		.object({
			session: handle,
			calls: z.array(bundleCall).min(1).max(50),
			stopOnRevert: z.boolean().default(false).describe('Stop at the first reverted call'),
		})
		.strict(),
}
