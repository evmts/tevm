[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / getCommonByChainId

# Function: getCommonByChainId()

> **getCommonByChainId**(`chainId`): [`Common`](../type-aliases/Common.md)\<`ChainFormatters` \| `undefined`, `Record`\<`string`, `unknown`\> \| `undefined`\> \| `undefined`

Look up a canonical viem `Chain` definition by numeric EIP-155 chain ID in O(1) time.
Returns `undefined` for unregistered, negative, or non-safe-integer chain IDs.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `chainId` | `number` | Positive safe integer EIP-155 chain ID. |

## Returns

[`Common`](../type-aliases/Common.md)\<`ChainFormatters` \| `undefined`, `Record`\<`string`, `unknown`\> \| `undefined`\> \| `undefined`

The matching `Chain` definition, or `undefined` if unknown.

## Example

```ts
import { getCommonByChainId } from '@tevm/common'

const base = getCommonByChainId(8453)
const hyperEvm = getCommonByChainId(999)
```
