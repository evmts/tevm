import { describe, expect, it } from 'vitest'
import styles from './styles.css?raw'

const [base, responsive] = styles.split('@media (max-width: 1120px)')
const [tablet, phone] = responsive.split('@media (max-width: 760px)')

describe('responsive contributor navigation', () => {
	it('shrinks the shell and wraps the phone actions', () => {
		expect(tablet).toMatch(/\.tevm-shell\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/)
		expect(phone).toMatch(/\.tevm-topbar\s*\{[^}]*flex-wrap:\s*wrap/)
	})

	it('keeps the first link reachable when the navigation overflows', () => {
		expect(tablet).toMatch(/\.tevm-sidebar nav\s*\{[^}]*justify-content:\s*safe flex-end/)
	})

	it('sticks the top bar to the viewport once the sidebar scrolls away', () => {
		expect(base).toMatch(/\.tevm-topbar\s*\{[^}]*top:\s*0;/)
		expect(tablet).not.toMatch(/\.tevm-topbar\s*\{[^}]*top:\s*66px/)
	})

	it('keeps the opaque keyboard outline inside the scrolling navigation', () => {
		expect(base).toContain('outline: 3px solid var(--brand)')
		expect(tablet).toMatch(/\.tevm-sidebar nav > a:focus-visible\s*\{[^}]*outline-offset:\s*-3px/)
	})
})
