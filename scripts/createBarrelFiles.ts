import fs from 'node:fs'
import path from 'node:path'

// Shell targets start at the repository root. Only rewrite an explicitly selected source directory.
const target = process.argv[2]
if (!target || process.argv.length !== 3) throw new Error('Usage: bun scripts/createBarrelFiles.ts <source-directory>')
const directory = fs.realpathSync(target)
if (directory === path.resolve(import.meta.dirname, '..'))
	throw new Error('Choose a source directory below the repository root')

const runtime = new Set<string>()
const modules = new Set<string>()
for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
	if (!file.isFile() || !/\.[jt]s$/.test(file.name)) continue
	const name = file.name.replace(/(\.d)?\.ts$|\.js$/, '')
	if (name === 'index' || /\.(spec|test|bench)\./.test(file.name)) continue
	modules.add(name)
	if (file.name.endsWith('.js')) runtime.add(name)
}

if (!modules.size) throw new Error(`No source modules in ${directory}`)

// Node loads only JavaScript. TypeScript resolves a .js specifier to its corresponding .ts or .d.ts.
const js: string[] = []
const ts: string[] = []
for (const name of [...modules].sort()) {
	const specifier = JSON.stringify(`./${name}.js`)
	if (runtime.has(name)) {
		const line = `export * from ${specifier}\n`
		js.push(line)
		ts.push(line)
	} else {
		ts.push(`export type * from ${specifier}\n`)
	}
}
fs.writeFileSync(path.join(directory, 'index.js'), js.join(''))
fs.writeFileSync(path.join(directory, 'index.ts'), ts.join(''))
