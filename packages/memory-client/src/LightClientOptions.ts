import type { ZevmLightBackend, ZevmLightClientOptions, ZevmLightNetwork } from '@tevm/node'
import type { Chain } from 'viem'

/**
 * Viem client options shared by both ways of creating a light client.
 * @inline
 */
type LightClientViemOptions = {
	/**
	 * Chain reported as `client.chain`. Defaults to viem's definition of `network`
	 * (`mainnet`, `sepolia`, `holesky` or `hoodi`).
	 */
	chain?: Chain
	/** Client name. Defaults to `'TEVM light client'`. */
	name?: string
	/** Client key. Defaults to `'tevm-light'`. */
	key?: string
}

/**
 * Options for `createLightClient`. Pass the `@evmts/zevm` light-client endpoints, or inject an
 * existing light backend (for example one shared between clients, or a test double).
 */
export type LightClientOptions = LightClientViemOptions &
	(
		| (ZevmLightClientOptions & { backend?: undefined })
		| {
				/** Existing light backend. `tevmClose` closes it. */
				backend: ZevmLightBackend | Promise<ZevmLightBackend>
				/** Network the backend verifies; selects the default `chain`. Defaults to `'mainnet'`. */
				network?: ZevmLightNetwork
				/** Run `sync()` on the injected backend before the first request. Defaults to `false`. */
				autoSync?: boolean
		  }
	)
