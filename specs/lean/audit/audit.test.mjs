// Build-time proof audit: `lake build` elaborates all five specifications and `Audit.lean`
// rejects any theorem that depends on `sorryAx`, `native_decide`, or a user axiom.
// Run:   node --test specs/lean/audit/audit.test.mjs
// Setup: see ../oracle.mjs for ELAN_HOME.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { lakeBuild } from '../oracle.mjs'

const here = import.meta.dirname

test('every theorem of the five specifications uses only standard axioms', () => {
	const output = lakeBuild(here)
	assert.doesNotMatch(output, /^(warning|error)/m, `the specifications must build with zero warnings:\n${output}`)
	assert.doesNotMatch(output, /declaration uses .sorry./, output)
})

test('the audit names every specification namespace', () => {
	const audit = readFileSync(join(here, 'Audit.lean'), 'utf8')
	for (const namespace of ['EngineFsm', 'HostSpec', 'PrimitivesSpec', 'ProtocolSpec', 'TransitionSpec'])
		assert.match(audit, new RegExp(`^#audit_proofs ${namespace}$`, 'm'))
})

test('the audit retains explicit checks for each transition safety theorem', () => {
	const lines = new Set(readFileSync(join(here, 'Audit.lean'), 'utf8').split(/\r?\n/))
	for (const name of [
		'Poller.poll_emits_at_most_maxReplay',
		'Poller.poll_emits_consecutive',
		'Poller.poll_stops_only_at_missing',
		'Poller.poll_after_subscribe_baselines',
		'Rpc.result_sound',
		'Rpc.wrong_id_is_fault',
		'Rollback.original_exit_restores',
		'Rollback.aggregate_requires_attempt',
	]) {
		assert.ok(lines.has(`#audit_proof TransitionSpec.${name}`), `missing audit for ${name}`)
	}
})
