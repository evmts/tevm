#!/usr/bin/env node
// usage: node build-index.mjs <tevm checkout> <commit sha> <path to typescript> > impact-index.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGraph } from './graph.mjs'

/** Compact, order-stable wire form. Edges are delta coded so gzip sees small repeated integers. */
export const encode = ({ packages, nodes, files, blobs }, extra) => ({
	version: 1,
	...extra,
	packages,
	// [path, first 10 hex of the git blob id, load node, [doc,start,end,node relative to load, or -1 for type-only]...]
	files: files.map((f) => [
		f.path,
		blobs.get(f.path).slice(0, 10),
		f.load,
		f.decls.flatMap((d) => [d.doc, d.start - d.doc, d.end - d.start, d.node]),
	]),
	names: nodes.map((n) => (n.kind === 'symbol' ? n.name : 0)),
	edges: nodes.map((n) => {
		let last = 0
		return [...n.out]
			.sort((a, b) => a - b)
			.map((t) => {
				const d = t - last
				last = t
				return d
			})
	}),
})

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [root, commit, typescript] = process.argv.slice(2)
	if (!root || !/^[0-9a-f]{40}$/.test(commit ?? '') || !typescript)
		throw new Error('usage: build-index.mjs <checkout> <sha40> <typescript path>')
	const policy = JSON.parse(readFileSync(join(root, 'factory/policy.json'), 'utf8'))
	const prePush = readFileSync(join(root, 'scripts/factory/mechanical-pre-push.mjs'), 'utf8')
	const hermeticExcludes = /--target=test:run'[^\]]*--exclude=([^'"]+)/.exec(prePush)?.[1].split(',') ?? []
	process.stdout.write(
		JSON.stringify(
			encode(buildGraph(root, typescript), { commit, protectedPaths: policy.trust.protectedPaths, hermeticExcludes }),
		),
	)
}
