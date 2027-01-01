#!/usr/bin/env node
// usage: node build-page.mjs <impact-index.json> > prove.html
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const index = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const script = `${read('plan.mjs').replace(/^export (const|function)/gm, '$1')}\n${read('page.js')}`
const style = read('page.css')
const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const html = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const suites = index.packages.filter((p) =>
	index.files.some((f) => f[0].startsWith(`${p.dir}/`) && /\.(spec|test)\./.test(f[0])),
)

process.stdout.write(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; base-uri 'none'; form-action 'none'">
<title>Prove a TEVM change</title>
<style>${style}</style>
</head>
<body>
<main>
<h1>Prove a TEVM change</h1>
<p>Paste a diff and get the tests that can catch a mistake in it, across every package, in the order to run them.</p>
<p class="dim">Indexed at <code>${html(index.commit.slice(0, 12))}</code>. Your diff stays in this page: it makes no network requests. Fuzz targets under <code>test/</code>, formal specs and docs are not indexed.</p>
<div id="tool" class="split" hidden>
<div>
<label for="change">Diff, paths, or exported names</label>
<textarea id="change" spellcheck="false" autocapitalize="off" autocomplete="off" aria-describedby="hint"></textarea>
<p id="hint" class="dim">For example, the output of <code>git diff main</code>. One path or name per line also works.</p>
<div class="row"><button type="button" id="example">Try an example</button><button type="button" id="link">Copy link to this plan</button></div>
</div>
<div>
<p id="status" role="status"></p>
<div id="result"></div>
</div>
</div>
<h2>Whole-package suites</h2>
<p>If you already know the package, this is its full suite.</p>
<div class="scroll"><table>
<thead><tr><th scope="col">Package</th><th scope="col">Command</th></tr></thead>
<tbody>
${suites.map((p) => `<tr><td>${html(p.name)}</td><td><code>${html(p.label ? `pnpm exec smthrs target ${p.label}` : `pnpm --dir ${p.dir} test:run`)}</code></td></tr>`).join('\n')}
</tbody>
</table></div>
</main>
<script type="application/json" id="index">${JSON.stringify(index).replaceAll('<', '\\u003c')}</script>
<script type="module">${script}</script>
</body>
</html>
`)
