import { explainRevert, formatExplanation } from './explainRevert.js'

const HEX_FIELDS = ['value', 'gas']

/**
 * Side-by-side adapter: the same client, whose failed simulated `tevmCall` rejects with the same error object plus
 * an `explanation` property. Name, code, data and `instanceof` are untouched, so existing handlers keep working.
 * Explaining never replaces the original failure; if it breaks, the cause is on `explanationError`. Mined calls and calls with overrides are passed
 * through unexplained.
 *
 * @template {{request: any, tevmCall: (params: any) => Promise<any>}} T
 * @param {T} client @param {import('./explainRevert.js').ExplainOptions} [options] @returns {T}
 */
export const withExplanations = (client, options) => ({
	...client,
	tevmCall: async (params) => {
		try {
			return await client.tevmCall(params)
		} catch (error) {
			const { addToMempool, addToBlockchain, stateOverride, code, blockTag, ...tx } = params
			if (!addToMempool && !addToBlockchain && !stateOverride && !code && tx.to && error && typeof error === 'object') {
				for (const key of HEX_FIELDS) if (typeof tx[key] === 'bigint') tx[key] = `0x${tx[key].toString(16)}`
				const explanation = await explainRevert(client, tx, { ...options, ...(blockTag ? { blockTag } : {}) }).catch(
					(problem) => void Object.defineProperty(error, 'explanationError', { value: problem, configurable: true }),
				)
				if (explanation)
					Object.defineProperty(error, 'explanation', {
						value: { ...explanation, toString: () => formatExplanation(explanation) },
						configurable: true,
					})
			}
			throw error
		}
	},
})
