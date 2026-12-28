[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / tevmDeploy

# Function: tevmDeploy()

> **tevmDeploy**(`client`, `params`): `Promise`\<[`CallResult`](../type-aliases/CallResult.md) & `object`\>

Submit contract creation through ZEVM, requiring a successful mined receipt unless explicitly queued.
Rejects `to`, `data`, and `code` so deployments cannot silently turn into calls or code overrides.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) | - |
| `params` | [`DeployParams`](../type-aliases/DeployParams.md) | - |

## Returns

`Promise`\<[`CallResult`](../type-aliases/CallResult.md) & `object`\>
