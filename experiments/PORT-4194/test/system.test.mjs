import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { encodeDeployData, getContractAddress } from 'viem'
import { compileFixtures } from '../fixtures/compile.mjs'
import { CHAIN_ID, DEPLOY_ORDER, DEPLOYER, fixtureSystem, rollupAddress, USER } from '../fixtures/system.mjs'
import { compileSystem } from '../src/compileSystem.mjs'
import { installPredeploy } from '../src/installPredeploy.mjs'
import { loadOriginal } from '../src/loadOriginal.mjs'
import { prepareImage } from '../src/prepareImage.mjs'

const artifacts = compileFixtures()
const { createMemoryClient, createContract, definePredeploy } = await loadOriginal()
const open = []
const client = (options) => {
	const c = createMemoryClient({ chainId: CHAIN_ID, ...options })
	open.push(c)
	return c
}
after(() => Promise.all(open.map((c) => c.tevmClose())))
const engineOf = (c) => c.transport.tevm
const builder = (chainId = CHAIN_ID) => () => engineOf(createMemoryClient({ chainId }))
const fails = (code) => (error) => error.code === code || assert.fail(`expected ${code}, got ${error.code}: ${error.message}`)

const dump = async (c) => {
	const raw = await engineOf(c).request({ method: 'anvil_dumpState', params: [] })
	return JSON.parse(Buffer.from(raw.slice(2), 'hex').toString()).accounts
}
const untouched = await dump(client())
/** Accounts that a system installation added. */
const added = async (c) => Object.fromEntries(Object.entries(await dump(c)).filter(([address]) => !(address in untouched)))

const system = fixtureSystem(artifacts)
const image = await compileSystem(system, builder())

/** Ground truth: ordinary deployment transactions that land on the same addresses. */
const deployForReal = async () => {
	const c = client()
	for (const name of DEPLOY_ORDER) {
		const { abi, bytecode, args, address } = system.contracts[name]
		const hash = await engineOf(c).request({
			method: 'eth_sendTransaction',
			params: [{ from: DEPLOYER, data: encodeDeployData({ abi, bytecode, args }), gas: '0x4c4b40' }],
		})
		const receipt = await engineOf(c).request({ method: 'eth_getTransactionReceipt', params: [hash] })
		assert.equal(receipt.status, '0x1')
		assert.equal(receipt.contractAddress.toLowerCase(), address.toLowerCase())
	}
	return c
}
/** Today's documented use: definePredeploy, then tevmSetAccount with the compiled runtime code. */
const installToday = async (c, { contracts }) => {
	for (const [name, { address, abi, bytecode, deployedBytecode }] of Object.entries(contracts)) {
		const { contract } = definePredeploy(createContract({ name, abi, bytecode, deployedBytecode, address }))
		await c.tevmSetAccount({ address: contract.address, deployedBytecode: contract.deployedBytecode })
	}
}
const read = (c, { contracts }, name, functionName, args = [], abi = contracts[name].abi) =>
	c.readContract({ address: contracts[name].address, abi, functionName, args })
const deposit = async (c, s) => {
	const hash = await engineOf(c).request({
		method: 'eth_sendTransaction',
		params: [{ from: USER, to: s.contracts.Bridge.address, data: '0xd0e30db0', value: '0x2710', gas: '0x7a120' }],
	})
	return (await engineOf(c).request({ method: 'eth_getTransactionReceipt', params: [hash] })).status
}

test('ground truth: an image equals a real deployment byte for byte', async () => {
	const truth = await added(await deployForReal())
	const c = client()
	await prepareImage(image)(engineOf(c))
	assert.equal(Object.keys(truth).length, 7) // six contracts and the escrow the bridge creates
	assert.deepEqual(await added(c), truth)
	assert.equal(await c.getBlockNumber(), 0n)
	assert.equal(await c.getTransactionCount({ address: DEPLOYER }), 0)
})

test('best current-stack improvement also equals ground truth when the caller supplies the order', async () => {
	const c = client()
	for (const name of DEPLOY_ORDER) {
		const { abi, bytecode, args, address } = system.contracts[name]
		await installPredeploy(engineOf(c), { address, from: DEPLOYER, initcode: encodeDeployData({ abi, bytecode, args }) })
	}
	assert.deepEqual(await added(c), await added(await deployForReal()))
})

test('today: the same system installs without an error and is silently wrong', async () => {
	const c = client()
	await installToday(c, system)
	assert.equal(await read(c, system, 'FeeOracle', 'scalar'), 0n)
	assert.equal(await read(c, system, 'FeeOracle', 'fee', [10_000n]), 0n) // a wrong number, not a failure
	assert.equal(await read(c, system, 'Registry', 'homeChain'), 0n)
	assert.equal(await read(c, system, 'Token', 'name'), '')
	assert.equal(await deposit(c, system), '0x0')
	assert.notDeepEqual(await added(c), await added(await deployForReal()))
})

test('control: today is correct for a contract without constructor effects', async () => {
	const only = { ...system, contracts: { VaultLogic: system.contracts.VaultLogic } }
	const c = client()
	await installToday(c, only)
	assert.equal(await c.getCode({ address: only.contracts.VaultLogic.address }), only.contracts.VaultLogic.deployedBytecode)
})

test('user task at 0x4200… addresses, on native and WASM nodes from the same image', async () => {
	const s = fixtureSystem(artifacts, rollupAddress)
	const install = prepareImage(JSON.parse(JSON.stringify(await compileSystem(s, builder()))))
	const wasm = readFileSync(join(dirname(createRequire(import.meta.url).resolve('@evmts/zevm/package.json')), 'src/zevm.wasm'))
	const states = []
	for (const options of [{}, { wasm }]) {
		const c = client(options)
		await engineOf(c).ready()
		await install(engineOf(c))
		assert.equal(await read(c, s, 'Token', 'name'), 'A system token whose name does not fit in one storage slot')
		assert.equal(await read(c, s, 'Vault', 'limit', [], artifacts.VaultLogic.abi), 5_000n)
		assert.equal(await deposit(c, s), '0x1')
		assert.equal(await read(c, s, 'Token', 'balanceOf', [USER]), 1_000n + 10_000n - 250n)
		assert.equal(await c.getBalance({ address: await read(c, s, 'Bridge', 'escrow') }), 10_000n)
		states.push(await added(c))
	}
	assert.deepEqual(states[0], states[1])
})

test('compilation is deterministic, order-independent and binds the chain it read', async () => {
	const reversed = { ...system, contracts: Object.fromEntries(Object.entries(system.contracts).reverse()) }
	const again = await compileSystem(system, builder())
	assert.equal(again.digest, image.digest)
	assert.deepEqual((await compileSystem(reversed, builder())).accounts, image.accounts)
	assert.equal(image.chainId, CHAIN_ID)
	const c = client({ chainId: 10 })
	await assert.rejects(prepareImage(image)(engineOf(c)), fails('WRONG_CHAIN'))
	assert.deepEqual(await added(c), {})
	const free = await compileSystem({ ...system, contracts: { VaultLogic: system.contracts.VaultLogic } }, builder())
	assert.equal(free.chainId, null)
	await prepareImage(free)(engineOf(c))
})

const one = (artifact, args = [], address = rollupAddress(0)) => ({ address, ...artifacts[artifact], args })
const compile = (contracts) => compileSystem({ chainId: CHAIN_ID, deployer: DEPLOYER, contracts }, builder())

test('refuses constructors that cannot be reproduced', async () => {
	await assert.rejects(compile({ a: one('Refuses') }), (e) => fails('CONSTRUCTOR_REVERTED')(e) && /0{62}07/.test(e.message))
	await assert.rejects(compile({ a: one('SelfAware') }), fails('SELF_OBSERVED'))
	await assert.rejects(compile({ a: one('SelfCaller') }), fails('SELF_OBSERVED'))
	await assert.rejects(compile({ a: one('Clock') }), fails('ENVIRONMENT_READ'))
	await assert.rejects(compile({ a: one('Needs', [rollupAddress(1)]), b: one('Needs', [rollupAddress(0)], rollupAddress(1)) }), fails('CYCLE'))
	await assert.rejects(compile({ a: one('Needs', [rollupAddress(9)]) }), fails('CONSTRUCTOR_REVERTED'))
	await assert.rejects(compile({ a: one('VaultLogic'), b: one('VaultLogic') }), fails('DUPLICATE_ADDRESS'))
	await assert.rejects(compile({ a: { ...one('VaultLogic'), bytecode: '0x60__$lib$__' } }), fails('BAD_BYTECODE'))
	await compile({ a: one('Heavy', [1_000n]) })
	await assert.rejects(compile({ a: one('Heavy', [20_000n]) }), fails('AUDIT_LIMIT'))
	const wrap = (runtimeLength, first = '00') => `0x60${first}5f5362${runtimeLength.toString(16).padStart(6, '0')}5ff3`
	await assert.rejects(compile({ a: { address: rollupAddress(0), abi: [], bytecode: wrap(24_577) } }), fails('CODE_TOO_LARGE'))
	await compile({ a: { address: rollupAddress(0), abi: [], bytecode: wrap(24_576) } })
	await assert.rejects(compile({ a: { address: rollupAddress(0), abi: [], bytecode: wrap(4, 'ef') } }), fails('RESERVED_CODE'))
})

test('control: the unaudited trick really is wrong for a self-observing constructor', async () => {
	const c = client()
	const { abi, bytecode } = artifacts.SelfAware
	await installPredeploy(engineOf(c), { address: rollupAddress(0), from: DEPLOYER, initcode: bytecode })
	assert.notEqual(await c.readContract({ address: rollupAddress(0), abi, functionName: 'seen' }), 0n)
	const hash = await engineOf(c).request({ method: 'eth_sendTransaction', params: [{ from: DEPLOYER, data: bytecode, gas: '0x4c4b40' }] })
	assert.ok(hash)
	assert.equal(await c.readContract({ address: getContractAddress({ from: DEPLOYER, nonce: 0n }), abi, functionName: 'seen' }), 0n)
})

test('damaged images, occupied addresses and rejected updates leave the node unchanged', async () => {
	const damaged = structuredClone(image)
	const slot = Object.values(damaged.accounts).find((a) => Object.keys(a.storage).length > 0).storage
	slot[Object.keys(slot)[0]] = `0x${'0'.repeat(63)}1`
	assert.throws(() => prepareImage(damaged), fails('BAD_DIGEST'))
	assert.throws(() => prepareImage({ ...image, format: 2 }), fails('BAD_FORMAT'))

	const c = client()
	const address = system.contracts.Token.address
	await c.setCode({ address, bytecode: '0x00' })
	const before = await dump(c)
	await assert.rejects(prepareImage(image)(engineOf(c)), fails('COLLISION'))
	assert.deepEqual(await dump(c), before)

	// A well-formed image with a value the node rejects halfway through.
	const { digestOf } = await import('../src/compileSystem.mjs')
	const bad = structuredClone(image)
	bad.accounts[Object.keys(bad.accounts).at(-1)].nonce = 'not-a-quantity'
	bad.digest = digestOf(bad)
	const d = client()
	const clean = await dump(d)
	await assert.rejects(prepareImage(bad)(engineOf(d)), fails('INSTALL_FAILED'))
	assert.deepEqual(await dump(d), clean)
})

test('installing keeps unrelated state, and nodes stay independent', async () => {
	const [a, b] = [client(), client()]
	const other = rollupAddress(200)
	await a.setBalance({ address: other, value: 9n })
	const install = prepareImage(image)
	await Promise.all([install(engineOf(a)), install(engineOf(b))])
	assert.equal(await a.getBalance({ address: other }), 9n)
	assert.equal(await deposit(a, system), '0x1')
	assert.equal(await read(b, system, 'Token', 'totalSupply'), 1_000n)
})

test('a system larger than one RPC batch installs, and a late rejection still restores the node', async () => {
	const contracts = {}
	for (let k = 0; k < 16; k++)
		for (const [name, c] of Object.entries(fixtureSystem(artifacts, (i) => rollupAddress(k * 8 + i)).contracts)) contracts[name + k] = c
	const large = await compile(contracts)
	const c = client()
	// Queued by another caller while the installation is in flight. It must survive.
	const other = rollupAddress(4_000)
	const installing = prepareImage(large)(engineOf(c))
	await Promise.all([installing, c.setBalance({ address: other, value: 9n })])
	assert.equal(Object.keys(await added(c)).length, 16 * 7 + 1)
	assert.equal(await deposit(c, { contracts: { Bridge: contracts.Bridge15 } }), '0x1')

	const { digestOf } = await import('../src/compileSystem.mjs')
	const bad = structuredClone(large)
	bad.accounts[Object.keys(bad.accounts).at(-1)].nonce = 'not-a-quantity'
	bad.digest = digestOf(bad)
	const d = client()
	await assert.rejects(prepareImage(bad)(engineOf(d)), fails('INSTALL_FAILED'))
	assert.deepEqual(await added(d), {})
})

test('control: anvil_loadState of a partial state erases the accounts it does not mention', async () => {
	const c = client()
	const partial = `0x${Buffer.from(JSON.stringify({ version: 1, accounts: await added(await deployForReal()) })).toString('hex')}`
	await c.tevmLoadState(partial)
	assert.equal(await c.getBalance({ address: USER }), 0n)
})
