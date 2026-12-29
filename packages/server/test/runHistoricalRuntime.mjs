import { execFileSync, spawnSync } from 'node:child_process'
import { accessSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const pinnedNode = readFileSync(new URL('../../../.nvmrc', import.meta.url), 'utf8').trim()
if (process.versions.node !== pinnedNode) throw new Error(`Run with Node ${pinnedNode}`)
const lean = process.env.LEAN ?? 'lean'
const cwd = new URL('../../../specs/lean/host/', import.meta.url)
const pin = readFileSync(new URL('lean-toolchain', cwd), 'utf8').trim()
const version = execFileSync(lean, ['--version'], { cwd, encoding: 'utf8', timeout: 30000 })
if (`leanprover/lean4:v${version.match(/version ([^,]+)/)?.[1]}` !== pin) throw new Error(`Expected ${pin}`)
// Older proof runners invoke lean via PATH. Propagate the explicitly selected executable.
const env = { ...process.env, LEAN: lean, ELAN_TOOLCHAIN: pin }
if (lean.includes('/')) env.PATH = `${lean.slice(0, lean.lastIndexOf('/'))}:${env.PATH ?? ''}`
const suites = [
	'./historicalLifecycle.test.mjs',
	'./historicalConnection.test.mjs',
	'./historicalSubscriptions.test.mjs',
	'./historicalPrecision.test.mjs',
	'./historicalPrecision.generated.test.mjs',
	'./historicalPrecision.formal.test.mjs',
	'./historicalMemoryClient.test.mjs',
	'./historicalWireGuard.test.mjs',
	'./historicalFormal.test.mjs',
	'../../node/test/historicalProtocol.test.mjs',
	'../../node/test/historicalLightSync.test.mjs',
	'../../node/test/historicalPerformance.test.mjs',
]
const paths = suites.map((path) => fileURLToPath(new URL(path, import.meta.url)))
for (const path of paths) accessSync(path)
const result = spawnSync(process.execPath, ['--test', ...paths], { stdio: 'inherit', env })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
