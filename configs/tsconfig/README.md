# `@tevm/tsconfig`

TEVM's shared TypeScript preset enables strict checking, including for JavaScript,
and uses NodeNext modules and resolution. It also enables declarations and
declaration maps. See [base.json](./base.json) for the full settings.

The example below works with TypeScript 5.9 and 6.0. The preset leaves
deprecation diagnostics enabled. If TypeScript 6 flags an option in your project,
migrate that option or set `"ignoreDeprecations": "6.0"` temporarily in a
TypeScript 6-only config. TypeScript 5.9 rejects that value.

From a package in the TEVM workspace, add the local preset as a dev dependency.

```sh
pnpm add -D '@tevm/tsconfig@workspace:^'
```

For a package with source files under `src`, use this `tsconfig.json`.

```json
{
	"extends": "@tevm/tsconfig/base.json",
	"compilerOptions": {
		"rootDir": "src",
		"outDir": "types"
	},
	"include": ["src"]
}
```

Run `pnpm exec tsc --noEmit` to check the package without writing files.
Use `pnpm exec tsc --emitDeclarationOnly` to write declarations to `types/`.
