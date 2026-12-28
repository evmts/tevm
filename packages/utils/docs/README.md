**@tevm/utils**

***

# @tevm/utils

Shared Ethereum ABI, hex/byte encoding, signature, invariant, and prefunded-account utilities for Tevm.

## Installation

Available via `tevm/utils` or as a standalone package:

```bash
pnpm add @tevm/utils viem
```

## Usage

```ts
import { PREFUNDED_ACCOUNTS, invariant, parseAbi, toHex } from '@tevm/utils'

invariant(PREFUNDED_ACCOUNTS.length > 0, 'Expected default prefunded accounts')
console.log(PREFUNDED_ACCOUNTS[0].address)
console.log(toHex(42n))
console.log(parseAbi(['function answer() view returns (uint256)']))
```

## Converting data interfaces to JSON types

`SerializeToJson` maps bigint fields to hex strings in both interfaces and
type aliases. It also converts nested records, arrays, and sets of primitive
values. The conversion happens in TypeScript. Convert the values separately
at runtime.

```ts
import { type SerializeToJson, toHex } from '@tevm/utils'

interface Receipt {
	readonly gasUsed: bigint
}

const receipt: Receipt = { gasUsed: 21_000n }
const wire: SerializeToJson<Receipt> = { gasUsed: toHex(receipt.gasUsed) }
const json = JSON.stringify(wire) // '{"gasUsed":"0x5208"}'
```

## Documentation

Visit [tevm.sh](https://tevm.sh/) for full documentation.

## License

[MIT](_media/LICENSE)
