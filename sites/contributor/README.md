# TEVM contributor portal

This static Vite app presents the repository's contribution paths using
`@smthrs/ui` components. It opens GitHub links for issues, forks,
discussions and security advisories. The portal never accepts credentials
or performs GitHub writes.

## Preview and verify

Follow the [workspace setup](../../CONTRIBUTING.md). Start in the repository
root and check the generated facts before launching the development server.

```sh
pnpm factory:contributor-data-check
pnpm factory:ui
```

Open the URL Vite prints. The [default port](vite.config.ts) is 4310.
Stop the server or open another terminal at the repository root to run
`pnpm factory:ui-check`. The [check target](PACKAGE.ts) covers type checking,
tests, lint and a production build.

When policy, issue forms or runnable targets change, edit the sources read
by the [generator](../../scripts/factory/contributor-data.mjs), run
`pnpm factory:contributor-data-write` and review the diff in
[src/generated/factory-data.json](src/generated/factory-data.json).

## Recheck the TypeScript exceptions

The app keeps `strict` enabled. The [project configuration](tsconfig.json)
disables `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` because
the [pinned UI package](package.json) ships TypeScript source. With
`@smthrs/ui` 0.35.0 each option still produces diagnostics in that source.

After updating the UI dependency, run the baseline and then try each flag
separately from the repository root.

```sh
pnpm --dir sites/contributor typecheck
pnpm --dir sites/contributor exec tsc --noEmit --exactOptionalPropertyTypes
pnpm --dir sites/contributor exec tsc --noEmit --noUncheckedIndexedAccess
```

The baseline should pass. Run both probes even if the first fails. When a
probe passes, enable that option in the project configuration and rerun
`pnpm factory:ui-check`.
