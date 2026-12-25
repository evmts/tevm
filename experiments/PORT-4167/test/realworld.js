import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { encodeFunctionData, zeroHash } from 'viem'
import { compile } from './chain.js'

const require = createRequire(import.meta.url)
const load = (path, name) => {
	const json = JSON.parse(readFileSync(require.resolve(path), 'utf8'))
	const code = json.bytecode ?? json.evm.bytecode.object
	return { name, abi: json.abi, bytecode: code.startsWith?.('0x') ? code : `0x${code.object ?? code}` }
}
/** Published packages, resolved from node_modules at test time. Nothing third-party is vendored here. */
export async function buildRealWorld(chain, options) {
	const resolve = (path) => ({ contents: readFileSync(require.resolve(path), 'utf8') })
	const oz = compile(
		{ 'Wrappers.sol': readFileSync(new URL('../contracts/Wrappers.sol', import.meta.url), 'utf8') },
		{ ...options, resolve },
	)
	const Factory = load('@uniswap/v2-core/build/UniswapV2Factory.json', 'Factory')
	const Pair = load('@uniswap/v2-core/build/UniswapV2Pair.json', 'Pair')
	const Router = load('@uniswap/v2-periphery/build/UniswapV2Router02.json', 'Router')
	const Weth = load('@uniswap/v2-periphery/build/WETH9.json', 'WETH9')
	const [admin, user, other] = chain.accounts
	const data = (artifact, functionName, args = []) => encodeFunctionData({ abi: artifact.abi, functionName, args })
	const run = async (to, artifact, fn, args, tx = {}) => {
		const receipt = await chain.send({ to, data: data(artifact, fn, args), ...tx })
		if (receipt?.status !== '0x1') throw new Error(`setup ${fn} failed`)
	}
	const read = async (to, artifact, fn, args) =>
		`0x${(await chain.request('eth_call', [{ to, data: data(artifact, fn, args) }, 'latest'])).slice(-40)}`
	const token = await chain.deploy(oz.Token)
	const token2 = await chain.deploy(oz.Token)
	const idle = await chain.deploy(oz.Token)
	const shares = await chain.deploy(oz.Shares, [token])
	const nft = await chain.deploy(oz.Nft)
	const roles = await chain.deploy(oz.Roles)
	const delay = await chain.deploy(oz.Delay, [[admin]])
	const weth = await chain.deploy(Weth)
	const factory = await chain.deploy(Factory, [admin])
	const router = await chain.deploy(Router, [factory, weth])
	for (const t of [token, token2]) {
		for (const [to, n] of [
			[user, 3000n],
			[admin, 5000n],
		])
			await run(t, oz.Token, 'mint', [to, n])
		for (const from of [user, admin]) await run(t, oz.Token, 'approve', [router, 2500n], { from })
	}
	await run(idle, oz.Token, 'mint', [user, 10n])
	await run(idle, oz.Token, 'pause', [])
	await run(token, oz.Token, 'approve', [shares, 200n], { from: user })
	await run(shares, oz.Shares, 'deposit', [100n, user], { from: user })
	await run(nft, oz.Nft, 'mint', [other, 7n])
	await run(weth, Weth, 'deposit', [], { from: user, value: '0x64' })
	const far = 5_000_000_000n
	await run(router, Router, 'addLiquidity', [token, token2, 2000n, 2000n, 0n, 0n, admin, far])
	const pair = await read(factory, Factory, 'getPair', [token, token2])
	const scheduled = [idle, 0n, data(oz.Token, 'unpause', []), zeroHash, zeroHash]
	await run(delay, oz.Delay, 'schedule', [...scheduled, 100n])
	const contracts = {
		[token]: { ...oz.Token, name: 'TokenA' },
		[token2]: { ...oz.Token, name: 'TokenB' },
		[idle]: { ...oz.Token, name: 'Idle' },
		[shares]: oz.Shares,
		[nft]: oz.Nft,
		[roles]: oz.Roles,
		[delay]: oz.Delay,
		[weth]: Weth,
		[factory]: Factory,
		[router]: Router,
		[pair]: Pair,
	}
	const at = (to, artifact, fn, args, tx) => ({ to, from: user, data: data(artifact, fn, args), ...tx })
	const path = [token, token2]
	const quote = (100n * 997n * 2000n) / (2000n * 1000n + 100n * 997n)
	const cases = [
		{
			name: 'OZ ERC20 transfer',
			call: at(idle, oz.Token, 'transfer', [other, 11n]),
			where: idle,
			facts: ['10', '11'],
			remedy: ['_paused', 'false'],
		},
		{
			name: 'OZ ERC20 balance',
			call: at(token, oz.Token, 'transfer', [other, 2901n]),
			where: token,
			facts: ['2900', '2901'],
			remedy: ['value', '2900'],
		},
		{
			name: 'OZ allowance',
			call: at(token, oz.Token, 'transferFrom', [admin, other, 5n]),
			where: token,
			facts: ['0', '5'],
			remedy: ['_allowances', '5'],
		},
		{
			name: 'OZ Ownable',
			call: at(token, oz.Token, 'mint', [user, 1n]),
			where: token,
			facts: [user, admin],
			remedy: ['msg.sender', admin],
		},
		{
			name: 'OZ cap',
			call: { ...at(token, oz.Token, 'mint', [user, 2001n]), from: admin },
			where: token,
			facts: ['8000', '2000'],
			remedy: ['amount', '2000'],
		},
		{
			name: 'OZ ERC4626 withdraw over max',
			call: at(shares, oz.Shares, 'withdraw', [101n, user, user]),
			where: shares,
			facts: ['100', '101'],
			remedy: ['assets', '100'],
		},
		{
			name: 'OZ ERC4626 deposit over allowance',
			call: at(shares, oz.Shares, 'deposit', [101n, user]),
			where: token,
			facts: ['100', '101'],
			remedy: ['assets', '100'],
		},
		{
			name: 'OZ ERC721 not approved',
			call: at(nft, oz.Nft, 'transferFrom', [other, user, 7n]),
			where: nft,
			facts: [user],
			remedy: ['msg.sender', other],
		},
		{
			name: 'OZ AccessControl role',
			call: at(roles, oz.Roles, 'keep', []),
			where: roles,
			facts: [user, 'false'],
			remedy: ['hasRole', 'true'],
		},
		{
			name: 'OZ Timelock not ready',
			call: { ...at(delay, oz.Delay, 'execute', scheduled), from: admin },
			where: idle,
			facts: [admin, delay],
			remedy: ['block.timestamp', undefined],
		},
		{
			name: 'WETH9 bare require',
			call: at(weth, Weth, 'withdraw', [101n]),
			where: weth,
			facts: ['100', '101'],
			remedy: ['wad', '100'],
		},
		{
			name: 'Uniswap router slippage',
			call: at(router, Router, 'swapExactTokensForTokens', [100n, quote + 1n, path, user, far]),
			where: router,
			facts: [String(quote), String(quote + 1n)],
			remedy: ['amountOutMin', String(quote)],
		},
		{
			name: 'Uniswap router expired',
			call: at(router, Router, 'swapExactTokensForTokens', [100n, 0n, path, user, 1000n]),
			where: router,
			facts: ['1000'],
			remedy: ['deadline', undefined],
		},
		{
			name: 'Uniswap router missing allowance',
			call: at(router, Router, 'swapExactTokensForTokens', [2501n, 0n, path, user, far]),
			where: token,
			facts: ['2501', '2500'],
			remedy: ['amountIn', '2500'],
		},
		{
			name: 'Uniswap router output above reserves',
			call: at(router, Router, 'swapTokensForExactTokens', [2000n, far, path, user, far]),
			where: router,
			facts: ['2000'],
			remedy: undefined,
		},
		{
			name: 'Uniswap pair invariant',
			call: at(pair, Pair, 'swap', [0n, 10n, user, '0x']),
			where: pair,
			facts: ['10'],
			remedy: undefined,
		},
		{
			name: 'Uniswap addLiquidity minimum',
			call: at(router, Router, 'addLiquidity', [token, token2, 100n, 50n, 60n, 0n, user, far]),
			where: router,
			facts: ['60', '50'],
			remedy: ['amountAMin', '50'],
		},
	]
	return { cases, contracts }
}
