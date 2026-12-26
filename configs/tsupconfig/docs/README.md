**@tevm/tsupconfig**

***

# `@tevm/tsupconfig`

Use [`createTsUpOptions`](https://github.com/evmts/tevm/blob/main/configs/tsupconfig/src/createTsupOptions.js)
to configure tsup for a TEVM workspace package.

From the consuming package, add the local preset and build it before the first import.

```sh
pnpm add -D '@tevm/tsupconfig@workspace:^'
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

Run `pnpm exec tsup` in the package directory. The preset reads the package
name from `package.json` in the current working directory and writes CommonJS
and ESM bundles with source maps to `dist/`.

`createTsUpOptions()` defaults to `src/index.js` and the `js` target. The
`js` and `browser` targets share a browser compatibility list, while `node`
targets Node.js 22. Extra tsup options such as `external` pass through to tsup.
For the default entry point, you can also import the ready-made `js`, `browser`
or `node` options from `@tevm/tsupconfig`.
