import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { InternalError } from '../../../packages/errors/src/ethereum/InternalErrorError.js'
import { validateCandidate } from '../../../scripts/factory/changeset-candidate-lib.mjs'
import { mdxToCleanMarkdown } from '../../../scripts/factory/emit-docs-markdown.mjs'

test('256 Lean decision vectors agree with production errors, candidate validation and fence filtering', () => {
	const file = fileURLToPath(new URL('Historical.lean', import.meta.url))
	const lines = execFileSync('lean', ['--run', file], {
		encoding: 'utf8',
		cwd: new URL('../host/', import.meta.url),
		timeout: 120000,
	})
		.trim()
		.split('\n')
	assert.equal(lines.length, 256)
	for (const [i, line] of lines.entries()) {
		const vector = JSON.parse(line)
		assert.equal(vector.i, i)
		const explicit = i % 3 === 0 ? undefined : i % 3 === 1 ? '' : 'explicit'
		const message = Math.floor(i / 3) % 2 === 0 ? '' : 'native message'
		const errorType = Math.floor(i / 6) % 2 === 0 ? '' : 'NativeFailure'
		const cause = Object.assign(new Error(message), { errorType })
		const actual = new InternalError('origin', {
			cause,
			...(explicit === undefined ? {} : { details: explicit }),
		})
		assert.equal(actual.details ?? '', vector.details, `detail case ${i}`)
		let wrapped = new InternalError('origin', {
			docsBaseUrl: 'https://diagnostics.example',
			docsPath: '/origin',
			docsSlug: 'native',
		})
		let unlinked = new InternalError('no origin', { docsPath: '' })
		for (let n = 0; n < i % 33; n++) {
			const wrap = (cause) =>
				new InternalError('wrapper', {
					cause,
					docsBaseUrl: 'https://wrong.invalid',
					docsPath: `/${n}`,
					docsSlug: 'wrong',
				})
			wrapped = wrap(wrapped)
			unlinked = wrap(unlinked)
		}
		assert.equal(
			unlinked.message.split('\n').find((s) => s.startsWith('Docs: ')),
			vector.fallback ? `Docs: ${vector.fallback}` : undefined,
			`missing origin case ${i}`,
		)
		assert.equal(
			wrapped.message.split('\n').find((s) => s.startsWith('Docs: ')),
			`Docs: ${vector.origin}`,
		)
		const name = Math.floor(i / 12) % 2 === 0 ? '@tevm/a' : '@tevm/missing'
		const bump = Math.floor(i / 24) % 2 === 0 ? 'patch' : 'giant'
		const summary = Math.floor(i / 48) % 2 === 0 ? 'Regression' : ''
		const dependency = Math.floor(i / 96) % 2 === 0 ? 'workspace:*' : '0.0.0'
		const findings = validateCandidate({
			changesets: [
				{
					name: 'probe.md',
					text: `---\n"${name}": ${bump}\n---\n${summary}\n`,
				},
			],
			packages: [
				{ name: '@tevm/a', version: '1.0.0', dependencies: {} },
				{
					name: '@tevm/b',
					version: '1.0.0',
					dependencies: { '@tevm/a': dependency },
				},
			],
		})
		assert.equal(findings.length === 0, vector.accepted, `candidate case ${i}`)
		const inside = i % 2 === 0
		const delimiter = Math.floor(i / 2) % 2 === 0
		const importLine = Math.floor(i / 4) % 2 === 0
		const wrapper = Math.floor(i / 8) % 2 === 0
		const payload = delimiter ? '```' : importLine ? "import { value } from 'tevm'" : wrapper ? '<Tabs>' : 'payload'
		const prefix = `# Probe\n${inside ? '```ts\n' : ''}`
		const suffix = (delimiter ? !inside : inside) ? '```\n' : ''
		const input = `${prefix}${payload}\n${suffix}`
		assert.equal(
			mdxToCleanMarkdown(input, 'fallback'),
			`${prefix}${vector.keep ? `${payload}\n` : ''}${suffix}`,
			`fence case ${i}`,
		)
	}
})
