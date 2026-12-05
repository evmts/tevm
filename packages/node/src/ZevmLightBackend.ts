import type { ZevmBackend } from './ZevmEngine.js'
import type { ZevmLightStatus } from './ZevmLightStatus.js'

/**
 * A {@link ZevmBackend} over `@evmts/zevm`'s WASM light client. `rpc` answers execution requests
 * with state proven against verified consensus headers.
 */
export type ZevmLightBackend = ZevmBackend & {
	/** Advance to the latest verified header. Resolves with the status after the sync. */
	sync: () => Promise<ZevmLightStatus>
	/** Return the current sync status. Throws after `close`. */
	status: () => ZevmLightStatus
}
