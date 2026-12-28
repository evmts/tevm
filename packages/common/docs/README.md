**@tevm/common**

***

# @tevm/common

Viem chain definitions, canonical chain-ID lookup helpers, and post-quantum hardfork metadata for TEVM.

## Look up a chain

From a consuming package in the TEVM workspace, install the local package and
its viem peer, then build the package and its workspace dependencies.

```sh
pnpm add '@tevm/common@workspace:^' 'viem@^2.58.10'
pnpm --filter '@tevm/common...' build:dist
```

Lookups use the bundled registry and work offline. An unknown chain ID or
an invalid value such as zero returns `undefined`.

```js
import { getCommonByChainId, tevmDefault } from '@tevm/common'

console.log(getCommonByChainId(8453)?.name) // Base
console.log(tevmDefault.id) // 31337
console.log(getCommonByChainId(0)) // undefined
```

## Exports

- `Common` is an alias for viem's `Chain`, and `tevmDefault` is the Foundry chain (`31337`).
- Re-exports all 700+ chains from `viem/chains` (including Ethereum, OP Mainnet, Base, Arbitrum, Polygon, Unichain, Berachain, Sonic, Ink, Soneium, World Chain, Abstract, HyperEVM, Monad, MegaETH, Tempo, Katana, Plume, Lens, Sepolia, Holesky, and Hoodi).
- `chainsById` and `getCommonByChainId(chainId)` provide O(1), collision-safe lookup by EIP-155 chain ID.
- `POST_QUANTUM_HARDFORKS` (`osaka`, `amsterdam`, `bogota`) and `POST_QUANTUM_PRECOMPILES` (`0x0200`–`0x0204`) expose post-quantum and EIP-8141 metadata aligned with ZEVM.

There is no mutable JavaScript execution configuration or `ethjsCommon` object. Native execution rules belong to ZEVM.
