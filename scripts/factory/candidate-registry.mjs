import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

/**
 * Packages exempt from Yarn's default one-day quarantine. A release publishes these together,
 * so the gate has to install them minutes after they appear.
 */
export const releasedTogether = ['@tevm/*', '@evmts/zevm', '@evmts/zevm-*']

// Only @tevm is served locally. viem, ZEVM and its platform binaries must
// resolve from the public registry, exactly as they would after publication.
export async function candidateRegistry(directory) {
	const packages = new Map()
	for (const filename of readdirSync(directory).filter((name) => name.endsWith('.tgz'))) {
		const path = join(directory, filename)
		const manifest = JSON.parse(execFileSync('tar', ['-xOf', path, 'package/package.json']))
		if (manifest.name !== 'tevm' && !manifest.name.startsWith('@tevm/')) continue
		if (packages.has(manifest.name)) throw new Error(`Duplicate archive for ${manifest.name}`)
		const integrity = `sha512-${createHash('sha512').update(readFileSync(path)).digest('base64')}`
		packages.set(manifest.name, { manifest, path, integrity })
	}
	const root = packages.get('tevm')
	if (!root) throw new Error('Missing tevm archive')
	const engine = packages.get('@tevm/node')?.manifest.optionalDependencies?.['@evmts/zevm']
	if (typeof engine !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(engine)) {
		throw new Error('Packed @tevm/node must declare an exact @evmts/zevm version')
	}
	const server = createServer((request, response) => {
		const [name, tarball] = request.url.slice(1).replace(/%2f/gi, '/').split('/-/')
		const pkg = packages.get(name)
		if (!pkg) return response.writeHead(404).end()
		if (tarball) {
			const stream = createReadStream(pkg.path)
			stream.on('error', () => response.destroy())
			return stream.pipe(response)
		}
		const { manifest, integrity } = pkg
		const { version } = manifest
		const dist = { tarball: `${url}/${name}/-/${name.split('/').at(-1)}-${version}.tgz`, integrity }
		response.setHeader('Content-Type', 'application/json')
		response.end(
			JSON.stringify({ name, 'dist-tags': { latest: version }, versions: { [version]: { ...manifest, dist } } }),
		)
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const url = `http://127.0.0.1:${server.address().port}`
	const expected = { tevm: root.manifest.version, '@evmts/zevm': engine }
	for (const name of Object.keys(root.manifest.dependencies)) {
		if (name.startsWith('@tevm/')) expected[name] = root.manifest.version
	}
	const integrities = Object.fromEntries(Array.from(packages, ([name, pkg]) => [name, pkg.integrity]))
	return { url, root: root.path, expected, integrities, close: () => server.close() }
}
