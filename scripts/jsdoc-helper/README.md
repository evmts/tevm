# JSDoc helper scripts

Run these scripts from the TEVM repository root. The root
[`package.json`](../../package.json) defines all three commands.

## Preview missing comments

```sh
pnpm run find-missing-jsdoc packages/common/src
```

The scanner prints matching JavaScript and TypeScript exports with suggested
comments. It leaves the files untouched. It uses line patterns and checks up
to five preceding lines for a comment terminator, so review the matches.

## Try both writers in a temporary directory

`jsdoc:add` edits one file in place. `jsdoc:batch` edits matching files under
a directory. Always pass a directory to the batch command because it defaults
to the current working directory.

```sh
scratch=$(mktemp -d)
printf '%s\n' 'export const answer = 42' > "$scratch/answer.ts"
printf '%s\n' 'export const greeting = "Hello"' > "$scratch/greeting.js"
pnpm run jsdoc:add "$scratch/answer.ts"
pnpm run jsdoc:batch "$scratch"
pnpm run find-missing-jsdoc "$scratch"
cat "$scratch/answer.ts" "$scratch/greeting.js"
```

The first writer adds a comment to `answer.ts`, the batch fills in
`greeting.js`, and the final scan reports no missing comments. The comments
are still drafts. Before committing real changes, replace the generated
descriptions, parameter and return types, and example imports. Run the
examples and review the diff for unrelated edits.
