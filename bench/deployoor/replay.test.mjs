import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkAnswers } from './answers.mjs'
import { replay } from './replay.mjs'

test('an equal-size but changed capture fails before loading any provider', async (t) => {
	const out = mkdtempSync(join(tmpdir(), 'deployoor-'))
	t.after(() => rmSync(out, { force: true, recursive: true }))
	for (let i = 0; i < 27; i++) {
		const line = JSON.stringify({ method: 'eth_chainId', params: [] })
		writeFileSync(join(out, `${i}.chain`), `${line}\n`.repeat(i < 6 ? 15 : 14))
	}
	await assert.rejects(replay({ out }), /Deployoor request trace changed/)
})

test('matching each other is insufficient if every engine drifts from the pinned results', () => {
	const changed = [['eth_getTransactionCount', '0x1']]
	for (const provider of ['edr', 'sync', 'async']) {
		assert.throws(() => checkAnswers(changed, provider), new RegExp(`${provider} replay changed`))
	}
})

test('missing fields are not equivalent to explicit nulls in the receipt or block', () => {
	const receipt = { status: '0x1', blockNumber: '0x1', transactionHash: '0x1', gasUsed: '0x5208', logs: [] }
	const check = (value) => checkAnswers([['eth_getTransactionReceipt', value]], 'edr')
	assert.throws(() => check(receipt), /contractAddress/)
	assert.throws(() => check({ ...receipt, contractAddress: null }), /edr replay changed/)
	assert.throws(() => checkAnswers([['eth_getBlockByNumber', { number: '0x1' }]], 'edr'), /gasLimit/)
})
