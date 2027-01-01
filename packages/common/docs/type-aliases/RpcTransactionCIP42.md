[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / RpcTransactionCIP42

# Type Alias: RpcTransactionCIP42\<isPending\>

> **RpcTransactionCIP42**\<`isPending`\> = `Omit`\<`TransactionBase`\<`Quantity`, `Index`, `isPending`\>, `"typeHex"`\> & `object` & `FeeValuesEIP1559`\<`Quantity`\>

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-ispending"></a> `isPending` *extends* `boolean` | `boolean` |

## Type Declaration

### accessList

> **accessList**: `AccessList`

### chainId

> **chainId**: `Index`

### feeCurrency

> **feeCurrency**: `Address` \| `null`

### gatewayFee

> **gatewayFee**: `Hex` \| `null`

### gatewayFeeRecipient

> **gatewayFeeRecipient**: `Address` \| `null`

### type

> **type**: `"0x7c"`
