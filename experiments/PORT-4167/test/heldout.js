import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { encodeFunctionData } from 'viem'
import { compile } from './chain.js'

const require = createRequire(import.meta.url)

/** Written after the source under test was frozen, against packages not used while it was developed. */
export async function buildHeldOut(chain, options) {
	const base = require.resolve('viem').replace(/node_modules\/viem\/.*/, 'node_modules/')
	const resolve = (path) => ({ contents: readFileSync(base + path, 'utf8') })
	const c = compile(
		{ 'HeldOut.sol': readFileSync(new URL('../contracts/HeldOut.sol', import.meta.url), 'utf8') },
		{ ...options, resolve },
	)
	const [admin, user, other] = chain.accounts
	const data = (a, functionName, args = []) => encodeFunctionData({ abi: a.abi, functionName, args })
	const run = async (to, a, fn, args, tx = {}) => {
		const receipt = await chain.send({ to, data: data(a, fn, args), ...tx })
		if (receipt?.status !== '0x1') throw new Error(`setup ${fn} failed`)
	}
	const sol = await chain.deploy(c.Sol)
	const vault = await chain.deploy(c.SolVault, [sol])
	const mate = await chain.deploy(c.Mate)
	const nft = await chain.deploy(c.MateNft)
	const multi = await chain.deploy(c.Multi)
	const puller = await chain.deploy(c.Puller)
	const auction = await chain.deploy(c.Auction, [4_000_000_000])
	await run(sol, c.Sol, 'mint', [user, 900n])
	await run(sol, c.Sol, 'approve', [vault, 600n], { from: user })
	await run(sol, c.Sol, 'approve', [puller, 50n], { from: user })
	await run(vault, c.SolVault, 'deposit', [400n, user], { from: user })
	await run(mate, c.Mate, 'mint', [user, 900n])
	await run(mate, c.Mate, 'approve', [puller, 1000n], { from: user })
	await run(nft, c.MateNft, 'mint', [other, 3n])
	await run(multi, c.Multi, 'mint', [user, 5n, 12n])
	await run(auction, c.Auction, 'bid', [], { from: other, value: '0x3e8' })
	const contracts = {
		[sol]: c.Sol,
		[vault]: c.SolVault,
		[mate]: c.Mate,
		[nft]: c.MateNft,
		[multi]: c.Multi,
		[puller]: c.Puller,
		[auction]: c.Auction,
	}
	const at = (to, a, fn, args, tx) => ({ to, from: user, data: data(a, fn, args), ...tx })
	const cases = [
		{
			name: 'Solady ERC20 balance',
			call: at(sol, c.Sol, 'transfer', [other, 501n]),
			where: sol,
			facts: ['501', '500'],
			remedy: ['amount', '500'],
		},
		{
			name: 'Solady ERC20 allowance',
			call: at(sol, c.Sol, 'transferFrom', [user, other, 7n], { from: other }),
			where: sol,
			facts: ['7', '0'],
			remedy: ['amount', '0'],
		},
		{
			name: 'Solady Ownable',
			call: at(sol, c.Sol, 'mint', [user, 1n]),
			where: sol,
			facts: [user, admin],
			remedy: ['msg.sender', admin],
		},
		{
			name: 'Solady ERC4626 withdraw',
			call: at(vault, c.SolVault, 'withdraw', [401n, user, user]),
			where: vault,
			facts: ['401', '400'],
			remedy: ['assets', '400'],
		},
		{
			name: 'Solady ERC4626 deposit allowance',
			call: at(vault, c.SolVault, 'deposit', [201n, user]),
			where: sol,
			facts: ['201', '200'],
			remedy: ['assets', '200'],
		},
		{
			name: 'Solady SafeTransferLib hides reason',
			call: at(puller, c.Puller, 'pull', [sol, user, 51n]),
			where: sol,
			facts: ['51', '50'],
			remedy: ['amount', '50'],
		},
		{
			name: 'Solmate balance underflow',
			call: at(mate, c.Mate, 'transfer', [other, 901n]),
			where: mate,
			facts: ['901', '900'],
			remedy: ['amount', '900'],
		},
		{
			name: 'Solmate through SafeTransferLib',
			call: at(puller, c.Puller, 'pull', [mate, user, 901n]),
			where: mate,
			facts: ['901', '900'],
			remedy: ['amount', '900'],
		},
		{
			name: 'Solmate ERC721 wrong from',
			call: at(nft, c.MateNft, 'transferFrom', [user, other, 3n]),
			where: nft,
			facts: [user, other],
			remedy: ['from', undefined],
		},
		{
			name: 'OZ ERC1155 balance',
			call: at(multi, c.Multi, 'safeTransferFrom', [user, other, 5n, 13n, '0x']),
			where: multi,
			facts: ['13', '12'],
			remedy: ['value', '12'],
		},
		{
			name: 'Auction minimum step',
			call: at(auction, c.Auction, 'bid', [], { value: '0x419' }),
			where: auction,
			facts: ['1049', '1050'],
			remedy: ['msg.value', '1050'],
		},
	]
	return { cases, contracts }
}
