# @tevm/errors

Tevm defines JSON-RPC, EVM, input validation, and client errors that extend its `BaseError`. The package also re-exports errors such as `InternalRpcError` from viem. These use viem’s own error hierarchy, so `instanceof BaseError` from `@tevm/errors` does not match them.

For lightweight clients, `import { BaseError } from '@tevm/errors/base'` loads the same constructor without loading viem. Both entry points share the class within each module format, so `instanceof` works with the root export.

## Installation

Available via `tevm/errors` or as a standalone package:

```bash
pnpm add @tevm/errors
```

## Usage

```ts
import { BaseError, NoSignerAvailableError } from '@tevm/errors'

const error = new NoSignerAvailableError('No unlocked signer available for transaction')
console.log(error instanceof BaseError, error.code, error.name)
```

`JSON.stringify(error)` includes enumerable subclass fields and causes. It renders bigints as decimal strings and ancestor references as `"[Circular]"`. The original objects keep their values and identity.

When you wrap a Tevm error with a documentation path, the message retains the original link, including its base URL and fragment. Plain object causes display bigint values as decimal strings in `details`.

```ts
import { AccountNotFoundError, type AccountNotFoundErrorParameters, InternalError } from '@tevm/errors'

const options: AccountNotFoundErrorParameters = {
	docsBaseUrl: 'https://docs.example.org',
	docsPath: '/accounts',
	docsSlug: 'lookup',
}
const cause = new AccountNotFoundError('Account missing', options)
const error = new InternalError('Lookup failed', { cause })
console.log(error.message.includes('https://docs.example.org/accounts#lookup')) // true
```

## Documentation

Visit [tevm.sh](https://tevm.sh/) for full documentation.

## License

[MIT](./LICENSE)
