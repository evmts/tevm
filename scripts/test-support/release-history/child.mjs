import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

export function runChild(...args) {
	const child = spawnSync(...args)
	assert.ifError(child.error)
	assert.equal(child.signal, null, child.stderr)
	assert.ok(Number.isInteger(child.status), child.stderr)
	return child
}
