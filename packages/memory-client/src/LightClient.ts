import type { ZevmEngine, ZevmLightStatus } from '@tevm/node'
import type { Chain, Client, PublicActions, Transport } from 'viem'

/** TEVM actions attached to a light client. */
export type LightClientActions = {
	/** Resolve once the light client is created and, with `autoSync`, has finished its first sync. */
	tevmReady: () => Promise<void>
	/** Close the engine and the light client. An in-flight first sync is aborted. */
	tevmClose: () => Promise<void>
	/** Advance to the latest verified consensus header and return the new status. */
	tevmLightSync: () => Promise<ZevmLightStatus>
	/** Return the light client's current sync status. */
	tevmLightStatus: () => Promise<ZevmLightStatus>
}

/**
 * Read-only viem client over `@evmts/zevm`'s consensus-verifying WASM light client or an injected
 * light backend. The selected backend is responsible for proving execution results.
 */
export type LightClient = Client<Transport<'tevm', { tevm: ZevmEngine }>, Chain | undefined> &
	PublicActions<Transport<'tevm', { tevm: ZevmEngine }>, Chain | undefined> &
	LightClientActions
