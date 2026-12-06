import type { MemoryClientOptions } from './MemoryClientOptions.js'

/**
 * Options for `createFullClient`: a persistent Nethermind-inspired ZEVM full client
 * backed by FlatDB, PathTrie, and NativeFlatKv LSM storage (`storageEngine: 'flat_lsm'`).
 */
export type FullClientOptions = Omit<MemoryClientOptions, 'datadir' | 'wasm'> & {
	/** Persistent directory where ZEVM stores FlatDB state, PathTrie nodes, and blocks. */
	datadir: string
}
