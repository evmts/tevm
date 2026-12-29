import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { generateTemplates } from './templates.js'

it('keeps __proto__ as an own storage key in an editable set-account script', () => {
	const stateDiff = { ['__proto__']: '0x01', slot: '0x02' }
	const { scriptTemplate } = generateTemplates('set-account', { local: true }, { stateDiff, balance: 1n })
	const declaration = scriptTemplate.split('\n').find((line) => line.startsWith('const params = '))
	expect(declaration).toBeDefined()
	const params = runInNewContext(`${declaration}\nparams`)
	expect(Object.hasOwn(params.stateDiff, '__proto__')).toBe(true)
	expect(Object.entries(params.stateDiff)).toEqual(Object.entries(stateDiff))
	expect(params.balance).toBe(1n)
})
