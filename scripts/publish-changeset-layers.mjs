import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ARCHIVE_MANIFEST, stagedArchive } from './factory/verify-publish-smoke.mjs'
import { discoverWorkspacePackages, planPublishLayers } from './prepare-changeset-publish.mjs'
import { verifyRegistryIntegrity } from './publish-registry-integrity.mjs'

const backup = JSON.parse(readFileSync('.changeset/.publish-prep-backup.json', 'utf8'))
const packages = discoverWorkspacePackages(process.cwd()).filter(
	({ relDir, pkg }) => !relDir.startsWith('..') && !pkg.private,
)
const layers = planPublishLayers(packages)
const manifests = new Map()
for (const { manifestPath, pkg } of packages) {
	if (!Object.hasOwn(backup.files, manifestPath)) {
		throw new Error(`Missing publish backup for ${pkg.name}`)
	}
	manifests.set(manifestPath, readFileSync(manifestPath, 'utf8'))
}

const artifacts = new Map()
const offlineTest = process.env.NODE_ENV === 'test' && process.env.TEVM_SKIP_REGISTRY_CHECK === '1'
if (!offlineTest) {
	const dir = process.env.TEVM_PUBLISH_ARCHIVE_DIR
	if (!dir) throw new Error('Missing tested npm archives')
	const { packages: entries } = JSON.parse(readFileSync(join(dir, ARCHIVE_MANIFEST), 'utf8'))
	for (const { pkg } of packages) {
		stagedArchive(dir, pkg, process.env.TEVM_PUBLISH_MANIFEST_SHA256)
		const { name, version } = pkg
		const scope = name.startsWith('@') ? name.split('/')[0] : undefined
		const registry =
			(scope && (pkg.publishConfig?.[`${scope}:registry`] || process.env[`npm_config_${scope}:registry`])) ||
			pkg.publishConfig?.registry ||
			process.env.npm_config_registry ||
			process.env.NPM_CONFIG_REGISTRY ||
			'https://registry.npmjs.org'
		artifacts.set(name, { name, version, integrity: entries[name].integrity, registry })
	}
	await verifyRegistryIntegrity([...artifacts.values()])
}

for (const layer of layers) {
	const active = new Set(layer.map(({ manifestPath }) => manifestPath))
	for (const { manifestPath, pkg } of packages) {
		writeFileSync(
			manifestPath,
			active.has(manifestPath)
				? manifests.get(manifestPath)
				: `${JSON.stringify({ ...pkg, private: true }, null, '\t')}\n`,
		)
	}
	console.log(`Publishing layer: ${layer.map(({ pkg }) => pkg.name).join(', ')}`)
	const result = spawnSync('changeset', ['publish', ...process.argv.slice(2)], { stdio: 'inherit' })
	if (result.error) throw result.error
	if (result.signal) throw new Error(`Changesets terminated with ${result.signal}`)
	if (result.status !== 0) process.exit(result.status)
	if (!offlineTest) {
		await verifyRegistryIntegrity(
			layer.map(({ pkg }) => artifacts.get(pkg.name)),
			{ published: true },
		)
	}
}
