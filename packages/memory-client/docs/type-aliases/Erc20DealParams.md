[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / Erc20DealParams

# Type Alias: Erc20DealParams

> **Erc20DealParams** = `object`

Set an account's ERC-20 balance by writing the token's balance storage slot.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="address"></a> `address` | `Address` | Holder whose `balanceOf` changes. |
| <a id="amount"></a> `amount` | `bigint` | - |
| <a id="erc20"></a> `erc20` | `Address` | ERC-20 token contract. |
| <a id="slot"></a> `slot?` | `Hex` \| `bigint` \| `number` | Exact hex storage key or numeric Solidity mapping base slot. Omit to discover the key. The balance must occupy the full word, even when the key is supplied. |
