[**@tevm/tsupconfig**](../README.md)

***

[@tevm/tsupconfig](../globals.md) / createTsUpOptions

# Function: createTsUpOptions()

> **createTsUpOptions**(`options?`): `Options`

Defined in: [createTsupOptions.js:17](https://github.com/evmts/tevm/blob/main/configs/tsupconfig/src/createTsupOptions.js#L17)

Creates tsup options for the current package and forwards extra options such as `external` and `noExternal`.
Choose the `js` (default), `browser`, or `node` preset with `target`.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | `Omit`\<`Options`, `"target"`\> & `object` | Defaults to bundling `src/index.js` into `dist/` in both CommonJS and ESM formats. |

## Returns

`Options`

The preset with the caller's overrides.

## Throws

If the target is not a supported preset name.
