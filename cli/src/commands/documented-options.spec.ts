import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/** Accepted before every command by `normalizeGlobalOptions`. */
const GLOBAL_FLAGS = new Set(['json', 'no-json', 'session'])
const DOCUMENTS = ['../../readme.md', '../../../docs/node/src/content/docs/reference/cli.mdx']
/** A shell example or command table row, as `<command> <rest of the line>`. */
const COMMAND_LINE = /^(?:npx tevm|node cli\/dist\/cli\.js|\| `tevm) ((?:action )?[a-z][a-z-]*)(.*)$/gm

const toCamelCase = (name: string) => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
const commands = import.meta.glob<{ options?: { shape: Record<string, unknown> } }>('./**/*.tsx')

it.each(DOCUMENTS)('documents only options that each command accepts in %s', async (document) => {
	const source = readFileSync(new URL(document, import.meta.url), 'utf8').replace(/\\\n\s*/g, ' ')
	const unknown: string[] = []
	let checked = 0
	for (const [, command = '', rest = ''] of source.matchAll(COMMAND_LINE)) {
		const flags = [...rest.matchAll(/--([a-z][a-z-]*)/g)].flatMap(([, flag]) => (flag ? [flag] : []))
		const load = commands[`./${toCamelCase(command.replace(' ', '/'))}.tsx`]
		if (!load) {
			unknown.push(command)
			continue
		}
		const shape = (await load()).options?.shape ?? {}
		for (const flag of flags) {
			checked++
			if (!GLOBAL_FLAGS.has(flag) && !(toCamelCase(flag) in shape)) unknown.push(`${command} --${flag}`)
		}
	}
	expect(unknown).toEqual([])
	expect(checked).toBeGreaterThan(5)
})
