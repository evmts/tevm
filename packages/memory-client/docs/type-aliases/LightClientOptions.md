[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / LightClientOptions

# Type Alias: LightClientOptions

> **LightClientOptions** = `object` & (`ZevmLightClientOptions` & `object` \| \{ `autoSync?`: `boolean`; `backend`: `ZevmLightBackend` \| `Promise`\<`ZevmLightBackend`\>; `network?`: `ZevmLightNetwork`; \})

Options for `createLightClient`. Pass the `@evmts/zevm` light-client endpoints, or inject an
existing light backend (for example one shared between clients, or a test double).

## Type Declaration

### chain?

> `optional` **chain?**: `Chain`

Chain reported as `client.chain`. Defaults to viem's definition of `network`
(`mainnet`, `sepolia`, `holesky` or `hoodi`).

### key?

> `optional` **key?**: `string`

Client key. Defaults to `'tevm-light'`.

### name?

> `optional` **name?**: `string`

Client name. Defaults to `'TEVM light client'`.
