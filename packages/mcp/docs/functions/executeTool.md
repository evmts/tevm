[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / executeTool

# Function: executeTool()

> **executeTool**(`name`, `input`, `sessions`, `options?`): `Promise`\<`unknown`\>

Executes one validated Tevm MCP tool against an isolated session manager.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | MCP tool name. |
| `input` | `unknown` | Untrusted MCP tool arguments. |
| `sessions` | \{ `close`: (`handle`) => `Promise`\<`boolean`\>; `closeAll`: () => `Promise`\<`void`\>; `createFork`: (`input`) => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>; `createLocal`: () => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\>; `get`: (`handle`) => `MemoryClient`; `size`: () => `number`; `withSession`: \<`T`\>(`handle`, `work`) => `Promise`\<`T`\>; \} | Session manager. |
| `sessions.close` | (`handle`) => `Promise`\<`boolean`\> | - |
| `sessions.closeAll` | () => `Promise`\<`void`\> | - |
| `sessions.createFork` | (`input`) => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\> | - |
| `sessions.createLocal` | () => `Promise`\<\{ `blockNumber`: `bigint`; `chainId`: `number`; `expiresAt`: `string`; `handle`: `string`; \}\> | - |
| `sessions.get` | (`handle`) => `MemoryClient` | - |
| `sessions.size` | () => `number` | - |
| `sessions.withSession` | \<`T`\>(`handle`, `work`) => `Promise`\<`T`\> | - |
| `options?` | `ToolOptions` | Server policy. `allowedProjectRoots` bounds `projectRoot` and defaults to `[process.cwd()]`. |

## Returns

`Promise`\<`unknown`\>

A JSON-safe tool result.

## Example

```js
import { createSessionManager, executeTool } from '@tevm/mcp'

const sessions = createSessionManager()
const result = await executeTool('evm_create_session', {}, sessions)
console.log(result.handle)
```
