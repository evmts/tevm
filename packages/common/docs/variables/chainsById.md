[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / chainsById

# Variable: chainsById

> `const` **chainsById**: `Readonly`\<`Record`\<`number`, [`Common`](../type-aliases/Common.md)\<`ChainFormatters` \| `undefined`, `Record`\<`string`, `unknown`\> \| `undefined`\>\>\>

Canonical `chainId -> Chain` lookup map across every chain exported by `@tevm/common`
(`viem/chains` plus `tevmDefault` for `31337`), resolving duplicate chain IDs
deterministically (e.g. `31337 -> tevmDefault`, `8453 -> base`, `999 -> hyperEvm`).
