import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const index = new URL('./docs/actions/README.md', import.meta.url)

test('the actions reference lists the public types and values of the facade', () => {
	const entry = fileURLToPath(new URL('./actions/index.ts', import.meta.url))
	const program = ts.createProgram([entry], { module: ts.ModuleKind.NodeNext, noEmit: true })
	const checker = program.getTypeChecker()
	const symbol = checker.getSymbolAtLocation(program.getSourceFile(entry))
	const names = checker.getExportsOfModule(symbol).map((member) => member.name)
	assert.ok(names.includes('tevmMine'), 'Build @tevm/actions before checking the facade.')
	const links = [...readFileSync(index, 'utf8').matchAll(/^- \[(\w+)\]\(([^)]+\.md)\)/gm)]
	assert.deepEqual(links.map(([, name]) => name).sort(), names.sort())
	for (const [, name, target] of links) {
		const heading = readFileSync(new URL(target, index), 'utf8').match(/^# (?:Function|Type Alias): (\w+)/m)
		assert.equal(heading?.[1], name, target)
	}
})

test('the parameter pages describe the current mining and deployment options', () => {
	const mine = readFileSync(new URL('type-aliases/MineParams.md', index), 'utf8')
	const deploy = readFileSync(new URL('type-aliases/DeployParams.md', index), 'utf8')
	assert.match(mine, /^# Type Alias: MineParams$/m)
	assert.match(mine, /\bblocks\b/)
	assert.match(mine, /\binterval\b/)
	assert.doesNotMatch(mine, /\bblockCount\b/)
	assert.match(deploy, /^# Type Alias: DeployParams$/m)
	assert.match(deploy, /\bbytecode\b/)
	assert.doesNotMatch(deploy, /\bsalt\b/)
})
