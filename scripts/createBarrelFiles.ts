import fs from 'node:fs'
import path from 'node:path'
import tsCompiler from 'typescript'

// Shell targets start at the repository root. Only rewrite an explicitly selected source directory.
const target = process.argv[2]
if (!target || process.argv.length !== 3) throw new Error('Usage: bun scripts/createBarrelFiles.ts <source-directory>')
const directory = fs.realpathSync(target)
if (directory === path.resolve(path.dirname(fs.realpathSync(process.argv[1])), '..'))
	throw new Error('Choose a source directory below the repository root')

const runtime = new Set<string>()
const sources = new Set<string>()
const modules = new Set<string>()
for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
	if (!file.isFile() || !/\.[jt]s$/.test(file.name)) continue
	const name = file.name.replace(/(\.d)?\.ts$|\.js$/, '')
	if (name === 'index' || /\.(spec|test|bench)\./.test(file.name)) continue
	modules.add(name)
	if (file.name.endsWith('.ts') && !file.name.endsWith('.d.ts')) sources.add(name)
	if (file.name.endsWith('.js')) runtime.add(name)
}

if (!modules.size) throw new Error(`No source modules in ${directory}`)

// Node cannot load an unbuilt runtime module through a .js specifier. Check the
// compiler's emitted code before replacing either barrel. Type-only modules
// emit at most an empty module marker.
for (const name of sources) {
	if (runtime.has(name)) continue
	const fileName = path.join(directory, `${name}.ts`)
	const result = tsCompiler.transpileModule(fs.readFileSync(fileName, 'utf8'), {
		fileName,
		reportDiagnostics: true,
		compilerOptions: {
			module: tsCompiler.ModuleKind.ESNext,
			target: tsCompiler.ScriptTarget.ESNext,
			removeComments: true,
		},
	})
	if (result.diagnostics?.some((item) => item.category === tsCompiler.DiagnosticCategory.Error))
		throw new Error(`Cannot parse ${fileName}. Barrels unchanged.`)
	const output = result.outputText.trim()
	if (output && output !== 'export {};')
		throw new Error(`Build ${name}.ts to ${name}.js before generating barrels. Barrels unchanged.`)
}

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
