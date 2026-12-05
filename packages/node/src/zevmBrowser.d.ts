import type { ZevmBackend } from './ZevmEngine.js'
import type { ZevmLightClientOptions } from './ZevmLightClientOptions.js'
import type { ZevmLightStatus } from './ZevmLightStatus.js'
import type { ZevmWasmOptions } from './ZevmWasmOptions.js'

export declare function createWasmBackend(options?: ZevmWasmOptions): Promise<ZevmBackend>

/** Execution options supported by the WASM factory. Older ZEVM releases omit this export. */
export declare const wasmBackendCapabilities:
	| { fork?: boolean; fetch?: boolean; hardfork?: boolean; postQuantum?: boolean }
	| undefined

export declare function createWasmLightClient(options: Omit<ZevmLightClientOptions, 'autoSync'>): Promise<{
	sync(): Promise<ZevmLightStatus>
	status(): ZevmLightStatus
	rpc(json: string): Promise<string | null>
	close(): void
}>
