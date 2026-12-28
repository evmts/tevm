import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compileSolidity } from '../../../packages/mcp/src/compileSolidity.js'

const packed = process.argv[2]
const manifest = JSON.parse(readFileSync(join(packed, 'package.json'), 'utf8'))
assert.equal(manifest.name, '@tevm/compiler')
assert.equal(manifest.version, '1.0.0')
const entry = manifest.exports['.'].import.default
const { compileSource, compileSources } = await import(pathToFileURL(join(packed, entry)))

// No SPDX header or version pragma, to produce multiple ordered diagnostics.
// The first declaration is an interface and cannot be deployed.
const source = `
interface A { function read() external view returns (uint256); }
contract Alpha {
    uint256 public count;
    function increment(uint256 amount) public { count += amount; }
}
contract Beta { function twice(uint256 x) public pure returns (uint256) { return x * 2; } }
`
const solcVersion = '0.8.39'

for (const anonymous of [true, false]) {
	const sourceName = anonymous ? '<anonymous>' : 'Contract.sol'
	const input = anonymous ? { sources: { [sourceName]: source } } : { source }
	const bytecodes = []
	for (const optimize of [true, false]) {
		const options = {
			solcVersion,
			hardfork: 'osaka', // solc 0.8.39 default, unlike the bundler's default
			optimizer: { enabled: optimize, runs: 200 },
			loggingLevel: 'silent',
		}
		// Source names affect metadata hashes and diagnostic locations. Exercise
		// both APIs with the same source unit name as the matching MCP input.
		const result = anonymous
			? await compileSource(source, options)
			: await compileSources({ [sourceName]: source }, options)
		const compiled = anonymous ? result.compilationResult : result.compilationResult[sourceName]
		const warnings = result.errors.filter((e) => e.severity === 'warning').map((e) => e.formattedMessage)
		assert.ok(warnings.length >= 2)
		assert.equal(compiled.contract.A.evm.bytecode.object, '')
		for (const contractName of [undefined, 'Beta']) {
			const actual = compileSolidity({ ...input, contractName, optimize })
			assert.equal(actual.compilerVersion, '0.8.39+commit.ce47f2c8.Emscripten.clang')
			assert.equal(actual.sourceName, sourceName)
			assert.equal(actual.contractName, contractName ?? 'Alpha')
			const expected = compiled.contract[actual.contractName]
			assert.deepEqual(actual.abi, expected.abi)
			assert.equal(actual.bytecode, `0x${expected.evm.bytecode.object}`)
			assert.equal(actual.deployedBytecode, `0x${expected.evm.deployedBytecode.object}`)
			assert.deepEqual(actual.warnings, warnings)
			if (!contractName) bytecodes.push(actual.bytecode)
		}
	}
	assert.notEqual(bytecodes[0], bytecodes[1])
	console.log(`MCP and packed @tevm/compiler match for ${sourceName}, two contracts and both optimizer settings.`)
}

// MCP exposes only fatal diagnostics on failure. Keep the source location
// and formatting from the compiler, without exposing the bundler's result type.
const invalid = 'contract Broken { function broken( }'
const failure = await compileSource(invalid, {
	solcVersion,
	hardfork: 'osaka',
	loggingLevel: 'silent',
	throwOnCompilationError: false,
})
const errors = failure.errors.filter((e) => e.severity === 'error').map((e) => e.formattedMessage)
assert.ok(errors.length > 0)
assert.throws(() => compileSolidity({ sources: { '<anonymous>': invalid } }), {
	message: `Solidity compilation failed:\n${errors.join('\n')}`,
})
