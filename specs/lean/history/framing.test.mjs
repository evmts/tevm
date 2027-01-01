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

test('production pending bytes agree with Lean for every four-unit word and chunk boundary', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-byte-count-'))
	try {
		const source = await readFile(new URL('ByteCount.lean', import.meta.url), 'utf8')
		const program = join(root, 'Counts.lean')
		await writeFile(program, `${source}\ndef main : IO Unit := ByteCount.vectors\n`)
		const rows = execFileSync('lean', ['--run', program], {
			encoding: 'utf8',
			cwd: new URL('../host/', import.meta.url),
			timeout: 120000,
		})
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line))
		const alphabet = ['a', 'λ', '文', '\ud800', '\udfff']
		assert.equal(rows.length, 625)
		for (const [index, counts] of rows.entries()) {
			const word = [125, 25, 5, 1].map((place) => alphabet[Math.floor(index / place) % 5]).join('')
			assert.deepEqual(
				counts,
				[0, 1, 2, 3, 4].map((n) => Buffer.byteLength(word.slice(0, n))),
			)
			for (let mask = 0; mask < 8; mask++) {
				const stream = createJsonRpcFrameExtractor()
				assert.deepEqual(stream.push('['), [])
				let start = 0
				for (let end = 1; end <= 4; end++) {
					if (end < 4 && !(mask & (1 << (end - 1)))) continue
					assert.deepEqual(stream.push(word.slice(start, end)), [])
					assert.deepEqual(stream.push(''), [])
					assert.equal(stream.remainingBytes(), 1 + counts[end], `word ${index}, split mask ${mask}`)
					start = end
				}
				assert.deepEqual(stream.push(']'), [`[${word}]`])
				assert.equal(stream.remainingBytes(), 0)
				assert.deepEqual(stream.push('\udfff'), [])
				assert.equal(stream.remainingBytes(), 3)
			}
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
