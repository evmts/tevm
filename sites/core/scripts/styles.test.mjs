import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('Vocs 2 and the legacy dark class select the same diagram and callout palette', () => {
	const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
	const rules = [...css.matchAll(/([^;{}]+)\{([^{}]+)\}/g)]
	const palette = (selector) => {
		const rule = rules.find(([, names]) => names.split(',').some((name) => name.trim() === selector))
		assert.ok(rule, `Missing palette for ${selector}`)
		return rule[2]
	}
	const dark = palette(':root[data-vocs-theme="dark"]')
	assert.equal(dark, palette(':root.dark'))
	assert.notEqual(dark, palette(':root'))
})
