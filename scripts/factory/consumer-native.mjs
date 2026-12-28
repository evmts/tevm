import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { simulate } from './consumer-simulation.mjs'

const tevm = createRequire(import.meta.resolve('tevm/node'))
const sdk = createRequire(tevm.resolve('@tevm/node'))
const zevm = createRequire(sdk.resolve('@evmts/zevm'))
const wasmFile = zevm.resolve('@evmts/zevm/zevm.wasm')
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const native = await simulate()
const binaries = process.report.getReport().sharedObjects.filter((path) => path.endsWith('/zevm.node'))
assert.equal(binaries.length, 1, 'Expected one loaded native ZEVM addon')
const wasm = await simulate(readFileSync(wasmFile))
assert.deepEqual(wasm, native)
console.log(JSON.stringify({ ...native, nativeSha256: sha256(binaries[0]), wasmSha256: sha256(wasmFile), wasmFile }))
