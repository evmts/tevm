import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { discoverWorkspacePackages, planPublishLayers } from './prepare-changeset-publish.mjs'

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
}
