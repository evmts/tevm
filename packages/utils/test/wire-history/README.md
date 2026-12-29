# JSON wire shapes

Run `node --test packages/utils/test/wire-history/consumer.test.mjs` from an installed workspace with the engine's pinned Lean toolchain. Run the quantity checks with Vitest in `packages/utils`. The latter use the package's real conversion exports and JSON round trips. The type itself performs no runtime encoding.

The three snapshot files contain the exact source blobs for `packages/utils/src/SerializeToJson.ts` before and after ca2e4c3a334c89573a8e242228e0fbe87590cf97 and after 2c7ea2124048f6c67733d767173a27c342d83d7d. The middle blob is also the parent version for the second fix. The temporary TypeScript project uses the current Hex type for every stage.

Lean models data paths composed of required fields, optional nullable fields and arrays. Each ends in a quantity, a set, a primitive union or an opaque service. The laws cover that grammar with a fixed encoding of bigint and sets. The compiler checks the generated types exhaustively through depth four and against 128 seeded paths at depths five through nine. These checks do not prove arbitrary TypeScript conditional types, package distribution or JavaScript equivalence. The diagnostic count measures total compiler instantiations for this run, without a timing threshold.
