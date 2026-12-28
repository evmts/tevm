[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmLightBackend

# Type Alias: ZevmLightBackend

> **ZevmLightBackend** = [`ZevmBackend`](ZevmBackend.md) & `object`

A [ZevmBackend](ZevmBackend.md) over `@evmts/zevm`'s WASM light client. `rpc` answers execution requests
with state proven against verified consensus headers.

## Type Declaration

### status

> **status**: () => [`ZevmLightStatus`](ZevmLightStatus.md)

Return the current sync status. Throws after `close`.

#### Returns

[`ZevmLightStatus`](ZevmLightStatus.md)

### sync

> **sync**: () => `Promise`\<[`ZevmLightStatus`](ZevmLightStatus.md)\>

Advance to the latest verified header. Resolves with the status after the sync.

#### Returns

`Promise`\<[`ZevmLightStatus`](ZevmLightStatus.md)\>
