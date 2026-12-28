[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / tevmDeal

# Function: tevmDeal()

## Call Signature

> **tevmDeal**(`client`, `params`): `Promise`\<`JsonValue`\>

Set an account's native balance.

### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) | - |
| `params` | [`NativeDealParams`](../type-aliases/NativeDealParams.md) | - |

### Returns

`Promise`\<`JsonValue`\>

The `anvil_setBalance` result.

## Call Signature

> **tevmDeal**(`client`, `params`): `Promise`\<[`Erc20DealResult`](../type-aliases/Erc20DealResult.md)\>

Set an ERC-20 balance without updating total supply. Prove its full word with call overrides.
Packed balances are unsupported even with an explicit slot.
If the backend rejects overrides, snapshot probing requires exclusive use of the client and node
throughout `tevmDeal`. Serialize writes to the affected slot through verification.

### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) | - |
| `params` | [`Erc20DealParams`](../type-aliases/Erc20DealParams.md) | - |

### Returns

`Promise`\<[`Erc20DealResult`](../type-aliases/Erc20DealResult.md)\>

The new balance and verified storage key.

### Throws

If slot proof or write verification fails. An AggregateError includes any restoration failure.

## Call Signature

> **tevmDeal**(`client`, `params`): `Promise`\<`JsonValue` \| [`Erc20DealResult`](../type-aliases/Erc20DealResult.md)\>

Set the native balance or the ERC-20 balance selected by `erc20`.

### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) | - |
| `params` | [`DealParams`](../type-aliases/DealParams.md) | - |

### Returns

`Promise`\<`JsonValue` \| [`Erc20DealResult`](../type-aliases/Erc20DealResult.md)\>

Native RPC result or ERC-20 balance and slot.
