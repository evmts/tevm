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
