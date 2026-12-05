# @tevm/common

Viem chain definitions, canonical chain-ID lookup helpers, and post-quantum hardfork metadata for TEVM.

- `Common` is an alias for viem's `Chain`, and `tevmDefault` is the Foundry chain (`31337`).
- Re-exports all 700+ chains from `viem/chains` (including Ethereum, OP Mainnet, Base, Arbitrum, Polygon, Unichain, Berachain, Sonic, Ink, Soneium, World Chain, Abstract, HyperEVM, Monad, MegaETH, Tempo, Katana, Plume, Lens, Sepolia, Holesky, and Hoodi).
- `chainsById` and `getCommonByChainId(chainId)` provide O(1), collision-safe lookup by EIP-155 chain ID.
- `POST_QUANTUM_HARDFORKS` (`osaka`, `amsterdam`, `bogota`) and `POST_QUANTUM_PRECOMPILES` (`0x0200`–`0x0204`) expose post-quantum and EIP-8141 metadata aligned with ZEVM.

There is no mutable JavaScript execution configuration or `ethjsCommon` object. Native execution rules belong to ZEVM.
