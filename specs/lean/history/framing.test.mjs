import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createJsonRpcFrameExtractor } from '../../../packages/server/src/internal/extractJsonRpcFrames.js'

test('production framing agrees with the existing proved chunking model for 256 seeded Unicode traces', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-framing-proof-'))
	try {
		const source = await readFile(new URL('../host/HostSpec.lean', import.meta.url), 'utf8')
		const marker = '\nend Framing\n'
		assert.equal(source.split(marker).length, 2)
		const framing = source.slice(0, source.indexOf(marker) + marker.length)
		// Keep every framing definition and proof verbatim, without the other namespaces.
		const main = await readFile(new URL('FramingMain.lean', import.meta.url), 'utf8')
		const program = join(root, 'Framing.lean')
		await writeFile(program, `import Lean\n${framing}\nend HostSpec\n${main}`)
		let seed = 0xbe047e00
		const cases = []
		for (let i = 0; i < 256; i++) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			const request = JSON.stringify({
				jsonrpc: '2.0',
				id: i,
				method: 'eth_call',
				params: ['🧪λ\\"}[]{', seed],
			})
			const chars = Array.from(`\ufeff${request}\u2007[${request}]bad\n{"pending":${i}`)
			const chunks = []
			while (chars.length) {
				seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
				chunks.push(chars.splice(0, 1 + (seed % 23)).join(''))
			}
			cases.push(chunks)
		}
		const output = execFileSync('lean', ['--run', program], {
			encoding: 'utf8',
			input: `${JSON.stringify(cases)}\n`,
			cwd: new URL('../host/', import.meta.url),
			timeout: 120000,
			maxBuffer: 2 * 1024 * 1024,
		})
		const records = output
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line))
		assert.equal(records.length, cases.length)
		for (const [i, chunks] of cases.entries()) {
			const extractor = createJsonRpcFrameExtractor()
			const frames = chunks.flatMap((chunk) => extractor.push(chunk))
			assert.deepEqual({ frames, remaining: extractor.remaining() }, records[i], `Lean framing case ${i}`)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
