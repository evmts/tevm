import { execFileSync } from 'node:child_process'
import { globSync, mkdtempSync, readFileSync, existsSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const manifest = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

function typeEntries(value) {
	if (typeof value === 'string') return /\.d\.[cm]?ts$/.test(value) ? [value.replace(/^\.\//, '')] : []
	return Object.values(value ?? {}).flatMap(typeEntries)
}

// Read the emitted trees directly. Flows' source globs skip ignored dist/
// and types/ directories, and the facade emits beside its source files.
function declarations(dir, pkg) {
	const patterns =
		pkg.name === 'tevm'
			? ['**/index.d.{ts,cts,mts}']
			: ['dist', 'types', 'src']
					.filter((folder) => !pkg.files || pkg.files.includes(folder))
					.map((folder) => `${folder}/**/*.d.{ts,cts,mts}`)
	const paths = globSync(patterns, { cwd: dir, exclude: ['node_modules', 'docs'] })
	const files = new Map(paths.sort().map((path) => [path, readFileSync(join(dir, path))]))
	if (!files.size) throw new Error(`${pkg.name}@${pkg.version}: no declarations in ${dir}`)
	for (const path of typeEntries([pkg.types, pkg.exports])) {
		if (!files.get(path)?.length) throw new Error(`${pkg.name}@${pkg.version}: missing declaration ${path}`)
	}
	return files
}

/** Enforce the pinned Api.Compat version rule on both ESM and CommonJS declaration trees. */
export function checkDeclarations(candidate, published) {
	const current = manifest(candidate)
	const previous = manifest(published)
	if (
		!current.name ||
		current.name !== previous.name ||
		[current, previous].some(({ version }) => typeof version !== 'string' || !version)
	) {
		throw new Error(`Invalid compatibility manifests for ${candidate} and ${published}`)
	}
	const actual = declarations(candidate, current)
	const baseline = declarations(published, previous)
	for (const path of new Set([...actual.keys(), ...baseline.keys()])) {
		if (actual.has(path) && baseline.get(path)?.equals(actual.get(path))) continue
		if (current.version === previous.version) {
			throw new Error(`${current.name}@${current.version}: declaration ${path} changed without a version bump`)
		}
		return
	}
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	const packages = process.argv.slice(2)
	if (!packages.length) throw new Error('Expected at least one package to check')
	for (const candidate of packages) {
		const { name } = manifest(candidate)
		const published = mkdtempSync(join(tmpdir(), 'tevm-published-'))
		try {
			// Match Npm.Published in the pinned Flows executor, including its pacote version.
			execFileSync('pnpm', ['dlx', 'pacote@21.0.0', 'extract', name, published], { stdio: 'inherit' })
			checkDeclarations(candidate, published)
		} finally {
			rmSync(published, { recursive: true, force: true })
		}
	}
}
