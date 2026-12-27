import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('historical and framing theorem dependencies contain only Lean foundational axioms', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-history-audit-'))
	try {
		const pin = (await readFile(new URL('../host/lean-toolchain', import.meta.url), 'utf8')).trim()
		const version = execFileSync('lean', ['--version'], {
			cwd: new URL('../host/', import.meta.url),
			encoding: 'utf8',
			timeout: 120000,
		})
		assert.equal(`leanprover/lean4:v${version.match(/version ([^,]+)/)?.[1]}`, pin)
		const history = await readFile(new URL('Historical.lean', import.meta.url), 'utf8')
		const bytes = await readFile(new URL('ByteCount.lean', import.meta.url), 'utf8')
		const host = await readFile(new URL('../host/HostSpec.lean', import.meta.url), 'utf8')
		const marker = '\nend Framing\n'
		assert.equal(host.split(marker).length, 2)
		const framing = host.slice(0, host.indexOf(marker) + marker.length)
		assert.doesNotMatch(framing, /^\s*import\s/m)
		const names = [
			...['concatenate', 'split_pair', 'incremental', 'empty_keeps_pending'].map((name) => `ByteCount.${name}`),
			...[
				'explicit_dominates',
				'native_fallback',
				'origin_survives_all_wrappers',
				'first_wrapper_fills_missing_origin',
				'protected_payload_retained',
				'top_import_removed',
				'balanced_pair_restores_state',
				'append_candidates',
				'poisoned_edge_rejected',
			].map((name) => `Historical.${name}`),
			...['run_append', 'extract_append', 'feed_chunks', 'extract_balanced', 'open_frame_depth'].map(
				(name) => `HostSpec.Framing.${name}`,
			),
		]
		const file = join(root, 'Audit.lean')
		await writeFile(
			file,
			`${bytes}\n${history.replace(/^import Lean\n/, '')}\n${framing}\nend HostSpec\n${names.map((name) => `#print axioms ${name}`).join('\n')}\n`,
		)
		const output = execFileSync('lean', [file], {
			encoding: 'utf8',
			cwd: new URL('../host/', import.meta.url),
			timeout: 120000,
		})
		const records = [...output.matchAll(/'([^']+)' (?:does not depend on any axioms|depends on axioms: \[([^\]]*)\])/g)]
		assert.deepEqual(
			records.map((match) => match[1]),
			names,
		)
		const allowed = new Set(['propext', 'Classical.choice', 'Quot.sound'])
		for (const record of records) {
			for (const axiom of (record[2] ?? '')
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean))
				assert.ok(allowed.has(axiom), `${record[1]} depends on ${axiom}`)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
