import type { Chain } from 'viem'
import * as viemChains from 'viem/chains'

const CANONICAL_CHAINS: ReadonlyArray<Chain> = [
	viemChains.foundry,
	viemChains.localhost,
	viemChains.mainnet,
	viemChains.base,
	viemChains.baseSepolia,
	viemChains.hyperEvm,
	viemChains.tempoMainnet,
	viemChains.tempoModerato,
	viemChains.zksync,
	viemChains.zksyncSepoliaTestnet,
	viemChains.quai,
	viemChains.nomina,
	viemChains.kaia,
	viemChains.kairos,
	viemChains.bitlayer,
	viemChains.bitlayerTestnet,
	viemChains.areonNetwork,
	viemChains.guruNetwork,
	viemChains.lineaGoerli,
	viemChains.statusSepolia,
	viemChains.giwaSepolia,
	viemChains.loadAlphanet,
	viemChains.xLayerTestnet,
	viemChains.zksyncLocalNode,
]

const buildChainsById = (): Readonly<Record<number, Chain>> => {
	const map: Record<number, Chain> = Object.create(null)
	for (const chain of CANONICAL_CHAINS) {
		map[chain.id] = chain
	}
	for (const candidate of Object.values(viemChains)) {
		if (!candidate || typeof candidate !== 'object' || typeof candidate.id !== 'number') continue
		if (map[candidate.id] === undefined) {
			map[candidate.id] = candidate
		}
	}
	return Object.freeze(map)
}

/**
 * Canonical `chainId -> Chain` lookup map across every chain exported by `@tevm/common`
 * (`viem/chains` plus `tevmDefault` for `31337`), resolving duplicate chain IDs
 * deterministically (e.g. `31337 -> tevmDefault`, `8453 -> base`, `999 -> hyperEvm`).
 */
export const chainsById: Readonly<Record<number, Chain>> = /* @__PURE__ */ buildChainsById()

/**
 * Look up a canonical viem `Chain` definition by numeric EIP-155 chain ID in O(1) time.
 * Returns `undefined` for unregistered, negative, or non-safe-integer chain IDs.
 *
 * @param chainId - Positive safe integer EIP-155 chain ID.
 * @returns The matching `Chain` definition, or `undefined` if unknown.
 * @example
 * import { getCommonByChainId } from '@tevm/common'
 *
 * const base = getCommonByChainId(8453)
 * const hyperEvm = getCommonByChainId(999)
 */
export const getCommonByChainId = (chainId: number): Chain | undefined => {
	if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined
	return chainsById[chainId]
}
