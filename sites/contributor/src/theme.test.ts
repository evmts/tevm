import { describe, expect, it } from 'vitest'
import { tevmThemeCss } from './theme'

const token = (name: string): string => {
	const value = tevmThemeCss.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1]
	if (!value) throw new Error(`theme.ts has no hex token --${name}`)
	return value
}

const luminance = (hex: string): number => {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
		const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string): number => {
	const [light = 0, dark = 0] = [luminance(token(a)), luminance(token(b))].sort((x, y) => y - x)
	return (light + 0.05) / (dark + 0.05)
}

describe('TEVM contributor theme', () => {
	it.each([
		['text-muted', 'bg'],
		['text-muted', 'surface-2'],
		['text-faint', 'surface'],
		['text-faint', 'hover'],
		['brand-strong', 'bg'],
		['brand-strong', 'surface-2'],
		['brand-strong', 'brand-soft'],
		['inverse-text', 'brand-strong'],
		['brand-on-dark', 'inverse-bg'],
		['success', 'success-soft'],
		['warning', 'warning-soft'],
		['danger', 'surface'],
		['score-good', 'surface'],
		['score-average', 'surface'],
		['score-poor', 'surface'],
	])('keeps --%s readable on --%s (WCAG AA, 4.5:1)', (foreground, background) => {
		expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5)
	})
})
