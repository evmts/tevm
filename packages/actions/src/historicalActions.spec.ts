import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// Keep the same standalone Node checks discoverable by the existing src/**/*.spec.ts CI glob.
// These are production-entrypoint unit/protocol checks; no native EVM coverage is claimed.
it('historical actions: independent production regression and seeded fuzz suite', () => {
	const suite = fileURLToPath(new URL('../test/historical/actions.node.mjs', import.meta.url))
	const output = execFileSync(process.execPath, ['--test', '--test-reporter=tap', suite], {
		encoding: 'utf8',
		timeout: 60_000,
		maxBuffer: 1024 * 1024,
	})
	expect(Number(output.match(/# pass (\d+)/)?.[1])).toBeGreaterThanOrEqual(33)
}, 65_000)
