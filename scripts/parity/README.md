# Package consumer comparisons

Run these opt-in checks from the Tevm root in a disposable environment with
workspace dependencies installed, public npm and GitHub access, and no credentials.
The commands build only the package surfaces under comparison. They do not change
Tevm's dependencies, compiler selection, import resolver or runtime exports.

## Contract

```sh
pnpm --filter '@tevm/contract...' run build:dist
pnpm --filter '@tevm/contract...' run build:types
node scripts/parity/contracts/check.mjs
```

The same consumer and strict TypeScript fixtures run twice. One directory resolves
the workspace package, and one installs an integrity-checked npm tarball. This keeps
the standalone candidate outside workspace resolution. The fixture compares deploy
arguments, method inputs, chained address and code overrides, and a generated
SimpleContract binding installed through Tevm's predeploy helper.

Tevm callers can rely on the inferred ABI methods, constructor arguments and
`InvalidBytecodeError` when deploy bytecode is missing. Standalone 1.0.1 still
throws a plain `Error`. Keep the workspace implementation until this difference is
resolved. When updating the candidate, review its version, integrity and Node engine
range together. Its declared Node minimum is newer than Tevm's current Node 24 pin.

## MCP compiler

```sh
bash scripts/parity/compiler/check.sh
```

The registry's `@tevm/compiler@1.0.0-next.148` exposes artifact resolution only.
The script builds and packs the compiler from a fixed evmts/tevm-bundler revision
using that checkout's lockfile. It exercises the packed JavaScript entry point
with solc 0.8.39. The compiler's `compileSource` uses `<anonymous>`, so that case
passes the same filename to MCP via `sources`. The `compileSources` case preserves
MCP's default `Contract.sol`. Exact creation and runtime bytecode comparisons
include source-dependent metadata. Both cases also check ABI, warning order,
optimizer settings, default contract selection and explicit selection. A malformed source checks fatal diagnostic formatting.

This comparison covers self-contained source only. Project roots, imports,
remappings and selection remain in MCP. Exercise those paths separately before
considering a change to MCP's compiler.
