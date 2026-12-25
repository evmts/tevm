/**
 * Adds the live runtime to a finished Vocs build without changing the site's source.
 * usage: node inject-vocs.mjs <vocs output with index.html> <candidate dist> <outdir>
 */
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [source, candidate, out] = process.argv.slice(2)
cpSync(source, out, { recursive: true })
cpSync(join(candidate, 'live'), join(out, 'live'), { recursive: true })
const tags = '<link rel="stylesheet" href="/live/style.css"><script type="module" src="/live/vocs.js"></script>'
const pages = readdirSync(out, { recursive: true }).filter((file) => file.endsWith('.html'))
for (const page of pages) {
	const html = readFileSync(join(out, page), 'utf8')
	if (html.includes('</head>')) writeFileSync(join(out, page), html.replace('</head>', () => `${tags}</head>`))
}
console.log(`${pages.length} Vocs pages updated`)
