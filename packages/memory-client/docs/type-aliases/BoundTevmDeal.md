[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / BoundTevmDeal

# Type Alias: BoundTevmDeal

> **BoundTevmDeal** = \{(`params`): `Promise`\<`JsonValue`\>; (`params`): `Promise`\<[`Erc20DealResult`](Erc20DealResult.md)\>; (`params`): `Promise`\<`JsonValue` \| [`Erc20DealResult`](Erc20DealResult.md)\>; \}

A deal action bound to a native or remote client.

## Call Signature

> (`params`): `Promise`\<`JsonValue`\>

### Parameters

| Parameter | Type |
| ------ | ------ |
| `params` | [`NativeDealParams`](NativeDealParams.md) |

### Returns

`Promise`\<`JsonValue`\>

## Call Signature

> (`params`): `Promise`\<[`Erc20DealResult`](Erc20DealResult.md)\>

### Parameters

| Parameter | Type |
| ------ | ------ |
| `params` | [`Erc20DealParams`](Erc20DealParams.md) |

### Returns

`Promise`\<[`Erc20DealResult`](Erc20DealResult.md)\>

## Call Signature

> (`params`): `Promise`\<`JsonValue` \| [`Erc20DealResult`](Erc20DealResult.md)\>

### Parameters

| Parameter | Type |
| ------ | ------ |
| `params` | [`DealParams`](DealParams.md) |

### Returns

`Promise`\<`JsonValue` \| [`Erc20DealResult`](Erc20DealResult.md)\>
