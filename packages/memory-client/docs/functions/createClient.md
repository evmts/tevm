[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / createClient

# Function: createClient()

> **createClient**\<`transport`, `chain`, `accountOrAddress`, `rpcSchema`, `tokens`\>(`parameters`): `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-transport"></a> `transport` *extends* `Transport` | - |
| <a id="type-parameter-chain"></a> `chain` *extends* `Chain` \| `undefined` | `undefined` |
| <a id="type-parameter-accountoraddress"></a> `accountOrAddress` *extends* `` `0x${string}` `` \| `Account` \| `undefined` | `undefined` |
| <a id="type-parameter-rpcschema"></a> `rpcSchema` *extends* `RpcSchema` \| `undefined` | `undefined` |
| <a id="type-parameter-tokens"></a> `tokens` *extends* `Tokens` \| `undefined` | `undefined` |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `parameters` | `ClientConfig`\<`transport`, `chain`, `accountOrAddress`, `rpcSchema`, `tokens`\> |

## Returns

### account

> **account**: `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`

The Account of the Client.

### batch?

> `optional` **batch?**: `object`

Flags for batch settings.

#### Type Declaration

#### batch.multicall?

> `optional` **multicall?**: `boolean` \| \{ `batchSize?`: `number`; `deployless?`: `boolean`; `wait?`: `number`; \}

Toggle to enable `eth_call` multicall aggregation.

##### Union Members

`boolean`

***

###### Type Literal

\{ `batchSize?`: `number`; `deployless?`: `boolean`; `wait?`: `number`; \}

###### batchSize?

> `optional` **batchSize?**: `number`

The maximum size (in bytes) for each calldata chunk.

###### Default

```ts
1_024
```

###### deployless?

> `optional` **deployless?**: `boolean`

Enable deployless multicall.

###### wait?

> `optional` **wait?**: `number`

The maximum number of milliseconds to wait before sending a batch.

###### Default

```ts
0
```

### cacheTime

> **cacheTime**: `number`

Time (in ms) that cached data will remain in memory.

### ccipRead?

> `optional` **ccipRead?**: `false` \| \{ `request?`: (`parameters`) => `Promise`\<`` `0x${string}` ``\>; \}

[CCIP Read](https://eips.ethereum.org/EIPS/eip-3668) configuration.

#### Union Members

`false`

***

##### Type Literal

\{ `request?`: (`parameters`) => `Promise`\<`` `0x${string}` ``\>; \}

###### request?

> `optional` **request?**: (`parameters`) => `Promise`\<`` `0x${string}` ``\>

A function that will be called to make the offchain CCIP lookup request.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `parameters` | `CcipRequestParameters` |

###### Returns

`Promise`\<`` `0x${string}` ``\>

###### See

https://eips.ethereum.org/EIPS/eip-3668#client-lookup-protocol

### chain

> **chain**: `chain`

Chain for the client.

### dataSuffix?

> `optional` **dataSuffix?**: `DataSuffix`

Data suffix to append to transaction data.

### experimental\_blockTag?

> `optional` **experimental\_blockTag?**: `BlockTag`

Default block tag to use for RPC requests.

### extend

> **extend**: \<`client`\>(`fn`) => `Client`\<`transport`, `chain`, `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`, `rpcSchema`, \{ \[K in string \| number \| symbol\]: client\[K\] \}, `tokens`\>

#### Type Parameters

| Type Parameter |
| ------ |
| `client` *extends* `object` & `ExactPartial`\<`ExtendableProtectedActions`\<`transport`, `chain`, `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`, `tokens`\>\> |

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `fn` | (`client`) => `client` |

#### Returns

`Client`\<`transport`, `chain`, `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`, `rpcSchema`, \{ \[K in string \| number \| symbol\]: client\[K\] \}, `tokens`\>

### key

> **key**: `string`

A key for the client.

### name

> **name**: `string`

A name for the client.

### pollingInterval

> **pollingInterval**: `number`

Frequency (in ms) for polling enabled actions & events.

### request

> **request**: `EIP1193RequestFn`\<`rpcSchema` *extends* `undefined` ? \[\{ `Method`: `"web3_clientVersion"`; `Parameters?`: `undefined`; `ReturnType`: `string`; \}, \{ `Method`: `"web3_sha3"`; `Parameters`: \[`data`: `` `0x${string}` ``\]; `ReturnType`: `string`; \}, \{ `Method`: `"net_listening"`; `Parameters?`: `undefined`; `ReturnType`: `boolean`; \}, \{ `Method`: `"net_peerCount"`; `Parameters?`: `undefined`; `ReturnType`: `` `0x${string}` ``; \}, \{ `Method`: `"net_version"`; `Parameters?`: `undefined`; `ReturnType`: `` `0x${string}` ``; \}\] : `rpcSchema`\>

Request function wrapped with friendly error handling

### scope

> **scope**: (`options?`) => `Client`\<`transport`, `chain`, `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`, `rpcSchema`, `undefined`, `tokens`\>

Creates a Client with the same configuration, transport, and extensions
that does not share in-flight requests, caches, or batches with other Clients.

Use a scope for each unit of work that must not wait on another's
requests, such as each request handled by a server or Worker. Calls with
the same `signal` return the same Client.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | \{ `signal?`: `AbortSignal`; \} | - |
| `options.signal?` | `AbortSignal` | Signal that aborts the scoped Client's requests and identifies the scope. Requests made with their own `signal` use it instead. |

#### Returns

`Client`\<`transport`, `chain`, `accountOrAddress` *extends* `` `0x${string}` `` ? `object` : `accountOrAddress`, `rpcSchema`, `undefined`, `tokens`\>

#### Example

```ts
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

const client = createPublicClient({ chain: mainnet, transport: http() })

export default {
  async fetch(request: Request) {
    const scoped = client.scope({ signal: request.signal })
    return Response.json({ blockNumber: String(await scoped.getBlockNumber()) })
  },
}
```

### tokens

> **tokens**: `tokens`

Collection of tokens declared on the Client.

### transport

> **transport**: `ReturnType`\<`transport`\>\[`"config"`\] & `ReturnType`\<`transport`\>\[`"value"`\]

The RPC transport

### type

> **type**: `string`

The type of client.

### uid

> **uid**: `string`

A unique ID for the client.
