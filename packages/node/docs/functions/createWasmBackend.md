[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / createWasmBackend

# Function: createWasmBackend()

> **createWasmBackend**(`options?`): `Promise`\<[`ZevmBackend`](../type-aliases/ZevmBackend.md)\>

Create a [ZevmBackend](../type-aliases/ZevmBackend.md) backed by `@evmts/zevm`'s compiled WebAssembly reactor.
Requires no Node built-ins and runs in browsers, edge workers, Deno, Bun, and Node.js.

When `wasm` is omitted in a browser or worker, `@evmts/zevm/browser` automatically fetches its bundled
`zevm.wasm` relative to the module URL. Pass `wasm` (raw bytes or a compiled `WebAssembly.Module`) when
running in Node.js, Cloudflare Workers, or custom asset setups. Explicit execution options and custom
fetch require corresponding capabilities from `@evmts/zevm/browser`.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`ZevmWasmOptions`](../type-aliases/ZevmWasmOptions.md) | - |

## Returns

`Promise`\<[`ZevmBackend`](../type-aliases/ZevmBackend.md)\>

## Throws

When `chainId` is not a positive safe integer, `wasm` is not a valid binary/module, or `fetch` is not a function.

## Throws

When `@evmts/zevm/browser` is unavailable or fails to instantiate the WASM reactor.

## Example

```ts
import { createWasmBackend, createZevmEngine } from '@tevm/node'
const engine = createZevmEngine({ backend: await createWasmBackend({ chainId: 31337 }) })
console.log(await engine.request({ method: 'eth_chainId' }))
await engine.close()
```
