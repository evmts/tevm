**@tevm/tsupconfig**

***

# `@tevm/tsupconfig`

Use [`createTsUpOptions`](https://github.com/evmts/tevm/blob/main/configs/tsupconfig/src/createTsupOptions.js)
to configure tsup for a TEVM workspace package.

The preset uses your installation of tsup for its option types. It supports
tsup `^8.5.1 || ^9.0.0`. From the consuming workspace package, install tsup and
the local preset, then build the preset before the first import.

```sh
pnpm add -D 'tsup@^9.0.0' '@tevm/tsupconfig@workspace:^'
pnpm --filter @tevm/tsupconfig build:dist
```

For a Node.js package with a TypeScript entry point, put this in `tsup.config.ts`.

```ts
import { createTsUpOptions } from '@tevm/tsupconfig'

export default createTsUpOptions({
	entry: ['src/index.ts'],
	target: 'node',
})
```

Run `pnpm exec tsup` in the package directory to write CommonJS and ESM bundles
with source maps to `dist/`. Importing `@tevm/tsupconfig` initializes the named
presets and reads `package.json` from the current working directory, even when
you import only the factory. Each factory call reads the current package name.

`createTsUpOptions()` defaults to `src/index.js` and the `js` target. The
`js` and `browser` targets share a browser compatibility list, while `node`
targets Node.js 22. Other target names throw a `TypeError`. Extra tsup options
such as `external` pass through to tsup.
For the default entry point, you can also import the ready-made `js`, `browser`
or `node` options from `@tevm/tsupconfig`.
