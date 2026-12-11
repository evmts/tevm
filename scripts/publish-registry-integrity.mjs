import { setTimeout as delay } from 'node:timers/promises'

/**
 * Verify the immutable npm versions served to downstream consumers. A new
 * release may start with missing versions. After a layer publishes, wait for
 * the public registry to expose exactly the tarballs that passed both installs.
 * @param {{ name: string, version: string, integrity: string, registry: string }[]} artifacts
 * @param {{ published?: boolean, lookup?: typeof fetch, sleep?: typeof delay, timeout?: number }} options
 */
export async function verifyRegistryIntegrity(
	artifacts,
	{ published = false, lookup = fetch, sleep = delay, timeout = 600_000 } = {},
) {
	const deadline = Date.now() + timeout
	let remaining = artifacts
	while (remaining.length) {
		const missing = await Promise.all(
			remaining.map(async (artifact) => {
				const { name, version, integrity, registry } = artifact
				const url = `${registry.replace(/\/+$/, '')}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`
				const response = await lookup(url, { signal: AbortSignal.timeout(30_000), cache: 'no-store' })
				if (response.status === 404) return artifact
				if (!response.ok) throw new Error(`Registry lookup for ${name}@${version} returned HTTP ${response.status}`)
				const remote = await response.json()
				if (remote.name !== name || remote.version !== version || remote.dist?.integrity !== integrity) {
					throw new Error(`Published ${name}@${version} differs from the archive tested by npm and Yarn`)
				}
			}),
		)
		remaining = missing.filter(Boolean)
		if (!published || !remaining.length) return
		if (Date.now() >= deadline) {
			throw new Error(
				`Published tarballs are still missing from the registry: ${remaining.map(({ name, version }) => `${name}@${version}`).join(', ')}`,
			)
		}
		await sleep(Math.min(10_000, deadline - Date.now()))
	}
}
