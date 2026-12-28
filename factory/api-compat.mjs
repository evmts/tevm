import { execFileSync } from 'node:child_process'
import { existsSync, globSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const manifest = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

function typeEntries(value) {
	if (typeof value === 'string') return /\.d\.[cm]?ts$/.test(value) ? [value.replace(/^\.\//, '')] : []
	return Object.values(value ?? {}).flatMap(typeEntries)
}

/** Each `types` or `exports` key that leads to a declaration, with the file it names. */
function typeExports(value, key) {
	if (typeof value === 'string') return /\.d\.[cm]?ts$/.test(value) ? [`${key}=${value.replace(/^\.\//, '')}`] : []
	return Object.entries(value ?? {}).flatMap(([name, child]) => typeExports(child, `${key} ${name}`))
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
	const entries = (pkg) =>
		[...typeExports(pkg.types, 'types'), ...typeExports(pkg.exports, 'exports')].sort().join('\n')
	if (current.version === previous.version && entries(current) !== entries(previous)) {
		throw new Error(`${current.name}@${current.version}: type exports changed without a version bump`)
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

/** Extract the published build of this exact version, or `latest` when the version is new. */
export function extractBaseline({ name, version }, dir, run = execFileSync) {
	// Match Npm.Published in the pinned Flows executor, including its pacote version.
	const extract = (spec) =>
		run('pnpm', ['dlx', 'pacote@21.0.0', 'extract', spec, dir], { encoding: 'utf8', stdio: 'pipe' })
	try {
		extract(`${name}@${version}`)
	} catch (error) {
		if (!/\bETARGET\b|No matching version found/.test([error.stderr, error.stdout, error.message].join('\n')))
			throw error
		extract(name)
	}
}

if (
	process.argv[1] &&
	existsSync(process.argv[1]) &&
	realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
	const packages = process.argv.slice(2)
	if (!packages.length) throw new Error('Expected at least one package to check')
	for (const candidate of packages) {
		const published = mkdtempSync(join(tmpdir(), 'tevm-published-'))
		try {
			extractBaseline(manifest(candidate), published)
			checkDeclarations(candidate, published)
		} finally {
			rmSync(published, { recursive: true, force: true })
		}
	}
}
