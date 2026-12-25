// The same six-contract system and the same deposit, installed today's way and from a system image.
import { compileFixtures } from './fixtures/compile.mjs'
import { CHAIN_ID, fixtureSystem, rollupAddress, USER } from './fixtures/system.mjs'
import { compileSystem } from './src/compileSystem.mjs'
import { loadOriginal } from './src/loadOriginal.mjs'
import { prepareImage } from './src/prepareImage.mjs'

const { createMemoryClient, createContract, definePredeploy } = await loadOriginal()
const system = fixtureSystem(compileFixtures(), rollupAddress)
const node = () => createMemoryClient({ chainId: CHAIN_ID })
const { Token, FeeOracle, Bridge } = system.contracts

const image = await compileSystem(system, () => node().transport.tevm)
console.log(`compiled ${Object.keys(image.accounts).length} accounts in order ${image.order.join(' > ')}\n${image.digest}\n`)

const show = async (label, install) => {
	const client = node()
	await install(client)
	const read = (c, functionName, args) => client.readContract({ address: c.address, abi: c.abi, functionName, args })
	const hash = await client.request({ method: 'eth_sendTransaction', params: [{ from: USER, to: Bridge.address, data: '0xd0e30db0', value: '0x2710', gas: '0x7a120' }] })
	const { status } = await client.request({ method: 'eth_getTransactionReceipt', params: [hash] })
	console.log(label, {
		tokenName: await read(Token, 'name'),
		feeOn10000: await read(FeeOracle, 'fee', [10_000n]),
		deposit: status === '0x1' ? 'succeeded' : 'reverted',
		userTokens: await read(Token, 'balanceOf', [USER]),
	})
	await client.tevmClose()
}
await show('today', async (client) => {
	for (const [name, { address, abi, bytecode, deployedBytecode }] of Object.entries(system.contracts)) {
		const { contract } = definePredeploy(createContract({ name, abi, bytecode, deployedBytecode, address }))
		await client.tevmSetAccount({ address: contract.address, deployedBytecode: contract.deployedBytecode })
	}
})
const install = prepareImage(image)
await show('image', (client) => install(client.transport.tevm))
