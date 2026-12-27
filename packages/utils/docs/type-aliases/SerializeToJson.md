[**@tevm/utils**](../README.md)

***

[@tevm/utils](../globals.md) / SerializeToJson

# Type Alias: SerializeToJson\<T\>

> **SerializeToJson**\<`T`\> = `T` *extends* [`JsonSerializableSet`](JsonSerializableSet.md)\<infer S\> ? `ReadonlyArray`\<`SerializeToJson`\<`S`\>\> : `T` *extends* [`JsonSerializableArray`](JsonSerializableArray.md) ? `SerializeToJson`\<`T`\[`number`\]\>[] : `T` *extends* `ReadonlyArray`\<`unknown`\> ? `{ [P in keyof T]: SerializeToJson<T[P]> }` : `T` *extends* `object` ? `Extract`\<`T` \| `T`\[keyof `T`\], (...`args`) => `unknown`\> *extends* `never` ? `{ [P in keyof T]: SerializeToJson<T[P]> }` : [`SetToHex`](SetToHex.md)\<`T`\> : [`BigIntToHex`](BigIntToHex.md)\<`T`\>

Defined in: [packages/utils/src/SerializeToJson.ts:56](https://github.com/evmts/tevm/blob/main/packages/utils/src/SerializeToJson.ts#L56)

Converts data records (including interfaces) and arrays recursively.
Bigints become hex strings and sets of supported primitives become readonly arrays.
Data interfaces need no string index signature. Property modifiers are preserved.
Functions and instances with methods, such as Date, keep their original type.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t"></a> `T` |

## Example

```ts
import type { SerializeToJson } from '@tevm/utils'

interface Receipt {
  readonly gasUsed: bigint
}
const receipt: SerializeToJson<Receipt> = { gasUsed: '0x5208' }
```
