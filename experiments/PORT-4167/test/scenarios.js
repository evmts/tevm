import { encodeFunctionData, keccak256, toHex } from 'viem'

/**
 * Hand-derived ground truth. `where` is the contract holding the failing check; `facts` are the current value and the
 * boundary a developer needs. `remedy` is a [input substring, passing value] pair that must appear among the verified ones.
 */
export async function build(chain, c) {
	const [admin, user, other] = chain.accounts
	const coin = await chain.deploy(c.Coin)
	const desk = await chain.deploy(c.Desk, [coin], { value: toHex(500n) })
	const front = await chain.deploy(c.Proxy, [coin])
	const data = (artifact, functionName, args = []) => encodeFunctionData({ abi: artifact.abi, functionName, args })
	const run = async (to, artifact, fn, args, tx = {}) => {
		const receipt = await chain.send({ to, data: data(artifact, fn, args), ...tx })
		if (receipt?.status !== '0x1') throw new Error(`setup ${fn} failed`)
	}
	await run(coin, c.Coin, 'mint', [user, 70n])
	await run(coin, c.Coin, 'mint', [desk, 40n])
	await run(coin, c.Coin, 'mint', [other, 500n])
	await run(coin, c.Coin, 'approve', [desk, 90n], { from: user })
	await run(coin, c.Coin, 'approve', [desk, 90n], { from: other })
	await run(front, c.Coin, 'mint', [user, 33n])
	await run(desk, c.Desk, 'lock', [5n, 4_000_000_000n], { from: user })
	const secret = 1234n
	const commitment = keccak256(toHex(secret, { size: 32 }))
	await run(desk, c.Desk, 'commit', [commitment])
	const contracts = { [coin]: c.Coin, [desk]: c.Desk, [front]: { ...c.Coin, name: 'Proxy' } }
	const D = (fn, args, tx) => ({ to: desk, from: user, data: data(c.Desk, fn, args), ...tx })
	const C = (fn, args, tx) => ({ to: coin, from: user, data: data(c.Coin, fn, args), ...tx })
	const nobody = '0x00000000000000000000000000000000000dead1'
	const guard = [
		{
			name: 'custom error with arguments',
			call: C('transferLoud', [other, 75n]),
			where: coin,
			facts: ['70', '75'],
			remedy: ['amount', '70'],
		},
		{
			name: 'bare require',
			call: C('transferQuiet', [other, 75n]),
			where: coin,
			facts: ['75', '70'],
			remedy: ['amount', '70'],
		},
		{
			name: 'arithmetic panic',
			call: C('transferPanic', [other, 75n]),
			where: coin,
			facts: ['75', '70'],
			remedy: ['amount', '70'],
		},
		{
			name: 'packed storage cap',
			call: C('underCap', [1007n]),
			where: coin,
			facts: ['1007', '1000'],
			remedy: ['cap', '1007'],
		},
		{
			name: 'access check, opaque error',
			call: C('adminOnly', []),
			where: coin,
			facts: [user, admin],
			remedy: ['msg.sender', admin],
		},
		{
			name: 'nested reason bubbles',
			call: D('pull', [80n]),
			where: coin,
			facts: ['80', '70'],
			remedy: ['amount', '70'],
		},
		{
			name: 'nested reason swallowed',
			call: D('pullHidden', [80n]),
			where: coin,
			facts: ['80', '70'],
			remedy: ['balances', '80'],
		},
		{
			name: 'returns false, no inner revert',
			call: D('payFalse', [other, 41n]),
			where: coin,
			facts: ['41', '40'],
			remedy: ['amount', '40'],
		},
		{
			name: 'decoy: handled inner failure',
			call: D('decoy', [22n]),
			where: desk,
			facts: ['22', '21'],
			remedy: ['qty', '21'],
			notBlame: coin,
		},
		{
			name: 'time lock in packed struct',
			call: D('release', []),
			where: desk,
			facts: ['4000000000'],
			remedy: ['block.timestamp', '4000000000'],
		},
		{
			name: 'underpaid',
			call: D('buy', [4n], { value: toHex(11n * 10n ** 9n) }),
			where: desk,
			facts: ['11000000000', '12000000000'],
			remedy: ['msg.value', '12000000000'],
		},
		{
			name: 'slippage formula',
			call: D('swap', [10_000n, 50_000n]),
			where: desk,
			facts: ['50000', '49357'],
			remedy: ['minOut', String((10_000n * 997n * 5_000_000n) / (1_000_000n * 1000n + 10_000n * 997n))],
		},
		{ name: 'array index', call: D('weightAt', [3n]), where: desk, facts: ['3', '2'], remedy: ['i', '2'] },
		{ name: 'loop total', call: D('sumBelow', [60n]), where: desk, facts: ['60', '61'], remedy: ['limit', '61'] },
		{
			name: 'contract cannot fund transfer',
			call: D('payout', [nobody, 501n]),
			where: desk,
			facts: ['501', '500'],
			remedy: ['amount', '500'],
		},
		{
			name: 'hash commitment',
			call: D('reveal', [99n]),
			where: desk,
			facts: [commitment.slice(2), keccak256(toHex(99n, { size: 32 })).slice(2)],
			remedy: ['commitment', keccak256(toHex(99n, { size: 32 }))],
		},
		{
			name: 'through a delegatecall proxy',
			call: { ...C('transferQuiet', [other, 34n]), to: front },
			where: coin,
			facts: ['34', '33'],
			remedy: ['balances', '34'],
		},
		{ name: 'two conditions fail', call: D('pull', [95n]), where: coin, facts: ['95', '90', '70'], together: 2 },
		{
			name: 'gas limit too low',
			call: D('burn', [40n], { gas: toHex(30_000n) }),
			where: desk,
			facts: ['30000'],
			remedy: ['gas', undefined],
		},
	]
	const controls = [
		{ name: 'control: call succeeds', call: C('underCap', [1000n]), expect: undefined },
		{ name: 'control: unconditional revert', call: D('disabled', []), expect: 'unexplained' },
		{ name: 'control: target has no code', call: D('ghost', [nobody, 1n]), expect: 'partial' },
		{ name: 'control: trace over engine budget', call: D('burnThen', [4000n, 1n]), expect: 'unavailable' },
	]
	return { guard, controls, contracts, coin, desk, front, admin, user, other }
}
