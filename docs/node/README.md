# TEVM Documentation (`tevm.sh` / `node.tevm.sh`)

Built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build).

`pnpm run build:app` runs `astro build` (including `starlight-links-validator` link checking) followed by `scripts/factory/emit-docs-markdown.mjs` to emit clean Markdown (`.md`) mirrors of every documentation page, the Obsidian Engineering Wiki (`/wiki/*.md`), Mythical History (`/wiki/mythical-history.md`), `llms.txt`, and `llms-full.txt` so both `https://tevm.sh` and the in-app Docs tab on [Smithers Cloud](https://smithers.sh/evmts/tevm/docs) serve every page cleanly.

## Commands

```bash
pnpm --filter @tevm/node-docs dev       # Local Starlight dev server
pnpm --filter @tevm/node-docs build:app # Static Astro build + Markdown mirrors
pnpm --filter @tevm/node-docs check     # Astro + TypeScript check
pnpm --filter @tevm/node-docs test      # Executable documentation tests (Vitest)
```
