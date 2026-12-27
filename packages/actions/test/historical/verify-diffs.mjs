import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

// Independent audit command; parent-supplied patches are not needed by normal CI tests.
// Usage from lane directory: node src/packages/actions/test/historical/verify-diffs.mjs actions-patches
const directory = process.argv[2]
assert.ok(directory, 'Supply directory containing <full-revision>.patch.gz')
const fixture = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const manifest = JSON.parse(fixture('replay-manifest.json'))
const fragments = JSON.parse(fixture('retired-fragments.json'))
const blob = (text) =>
	createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0`)
		.update(text)
		.digest('hex')
const readPatch = (revision) => readFileSync(resolve(directory, `${revision}.patch.gz`))
let modules = 0,
	expressions = 0
for (const [name, metadata] of Object.entries(manifest)) {
	const text = gunzipSync(readPatch(metadata.revision)).toString()
	const block = text.split('diff --git ').find((part) => part.startsWith(`a/packages/actions/src/${name} `))
	assert.ok(block, name)
	const [, before, after] = block.match(/index (\w+)\.\.(\w+)/)
	assert.ok(metadata.beforeBlob.startsWith(before))
	assert.ok(metadata.afterBlob.startsWith(after))
	const oldText = fixture(`pre-87b59181/${name}.txt`)
	assert.equal(blob(oldText), metadata.beforeBlob)
	const lines = oldText.match(/.*\n|.+$/g) ?? []
	const output = []
	let cursor = 0
	for (const hunk of block.split(/^@@ /m).slice(1)) {
		const newline = hunk.indexOf('\n')
		const oldStart = Number(hunk.slice(0, newline).match(/^-(\d+)/)[1]) - 1
		output.push(...lines.slice(cursor, oldStart))
		cursor = oldStart
		for (const line of hunk.slice(newline + 1).match(/.*\n|.+$/g) ?? []) {
			if (line.startsWith(' ') || line.startsWith('-')) assert.equal(lines[cursor++], line.slice(1))
			if (line.startsWith(' ') || line.startsWith('+')) output.push(line.slice(1))
		}
	}
	output.push(...lines.slice(cursor))
	assert.equal(blob(output.join('')), metadata.afterBlob)
	modules++
}
for (const [revision, entry] of Object.entries(fragments)) {
	const compressed = readPatch(revision)
	assert.equal(createHash('sha256').update(compressed).digest('hex'), entry.patchGzipSha256)
	const patch = gunzipSync(compressed).toString()
	for (const [version, omitted] of [
		['before', '+'],
		['after', '-'],
	]) {
		const body = patch
			.split('diff --git ')[1]
			.split(/^@@ .*\n/m)
			.slice(1)
			.join('')
		const reconstructed = body
			.split('\n')
			.filter((line) => [' ', '+', '-'].includes(line[0]) && line[0] !== omitted)
			.map((line) => line.slice(1))
			.join('\n')
		assert.ok(reconstructed.includes(entry[version]), `${revision} ${version}: fragment absent from diff`)
		expressions++
	}
}
process.stdout.write(
	`${modules} reconstructed modules match both diff blob IDs; ${expressions} original fragments match supplied diffs\n`,
)
