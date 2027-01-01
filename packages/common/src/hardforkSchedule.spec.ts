import { describe, expect, it } from 'vitest'
import { POST_QUANTUM_HARDFORKS as hardforks } from './postQuantum.js'

const forks = ['osaka', 'amsterdam', 'bogota'] as const

// Reference fixture from docs/variables/POST_QUANTUM_HARDFORKS.md, indexed
// by EIP so membership can be checked independently of list order.
const forkByEip = new Map<number, (typeof forks)[number]>([
	[2780, 'amsterdam'],
	[7823, 'osaka'],
	[7825, 'osaka'],
	[7843, 'amsterdam'],
	[7883, 'osaka'],
	[7918, 'osaka'],
	[7928, 'amsterdam'],
	[7934, 'osaka'],
	[7939, 'osaka'],
	[7951, 'osaka'],
	[8037, 'amsterdam'],
	[8141, 'bogota'],
	[8250, 'bogota'],
	[8288, 'bogota'],
])

describe('hardfork schedule', () => {
	it('assigns each canonical name and alias to exactly one fork', () => {
		const labels = Object.entries(hardforks).flatMap(([key, fork]) => {
			expect(fork.name).toBe(key)
			return [fork.name, ...fork.aliases].map((label) => [label, key] as const)
		})
		expect(labels.sort(([a], [b]) => a.localeCompare(b))).toEqual([
			['amsterdam', 'amsterdam'],
			['bogota', 'bogota'],
			['fusaka', 'osaka'],
			['glamsterdam', 'amsterdam'],
			['hegota', 'bogota'],
			['osaka', 'osaka'],
		])
	})

	it.each(forks)('%s lists exactly one copy of each assigned EIP and no others', (name) => {
		const eips: readonly number[] = hardforks[name].eips
		for (const [eip, owner] of forkByEip) {
			const count = eips.filter((id) => id === eip).length
			expect(count, `EIP-${eip}`).toBe(name === owner ? 1 : 0)
		}
		for (const eip of eips) {
			expect(forkByEip.has(eip), `unscheduled EIP-${eip}`).toBe(true)
		}
	})

	it.each(forks)('%s gates frame transactions and keyed nonces together', (name) => {
		const fork = hardforks[name]
		const eips: readonly number[] = fork.eips
		expect(fork.eip8141).toBe(eips.includes(8141))
		expect(fork.eip8141).toBe(eips.includes(8250))
	})
})
