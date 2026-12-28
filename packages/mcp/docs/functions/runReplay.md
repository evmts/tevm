[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / runReplay

# Function: runReplay()

> **runReplay**(`bundle`, `wasm`, `changes?`): `Promise`\<\{ `differences`: `string`[]; `frame`: `CallFrame`; `missing`: `string`[]; `outcome`: `ReplayOutcome`; `reproduced`: `boolean`; \}\>

Runs a replay bundle with no network access and compares the result with the recorded one. This function runs in
Node.js and in browsers.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `bundle` | `ReplayBundle` | Parsed bundle. |
| `wasm` | `Uint8Array`\<`ArrayBuffer`\> \| `Module` | Engine module. |
| `changes?` | `ReplayChanges` | Inputs to change for a what-if run. |

## Returns

`Promise`\<\{ `differences`: `string`[]; `frame`: `CallFrame`; `missing`: `string`[]; `outcome`: `ReplayOutcome`; `reproduced`: `boolean`; \}\>

Result.
  A non-empty `missing` means the run left the recorded state, so its outcome proves nothing.

## Example

```js
import { loadEngineWasm } from './loadEngineWasm.js'
import { runReplay } from './runReplay.js'

const { reproduced } = await runReplay(bundle, await loadEngineWasm())
```
