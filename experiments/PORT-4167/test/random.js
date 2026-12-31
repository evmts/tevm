import { encodeFunctionData } from 'viem'
import { compile } from './chain.js'

/** Deterministic PRNG so a seed names a corpus. */
const prng = (seed) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * Generates contracts with one planted failing check that is monotone in the argument `a`. The expected boundary is
 * computed here with plain bigint evaluation, without the engine or the code under test.
 */
export function generate(seed, count, shapes = 'first') {
	const random = prng(seed)
	const int = (lo, hi) => BigInt(lo + Math.floor(random() * (hi - lo + 1)))
	const pick = (list) => list[Math.floor(random() * list.length)]
	const cases = []
	let source =
		'pragma solidity ^0.8.20;\ncontract Noise { uint256 public n = 5; function fail() external view { require(n > 9, "NOISE"); } }\n'
	for (let i = 0; i < count; i++) {
		const [k1, k2, k3] = [int(1, 50), int(1, 9), int(1, 40)]
		const [s0, s1, m, b] = [int(0, 900), int(0, 900), int(0, 900), int(1, 60)]
		const max = (x, y) => (x > y ? x : y)
		// 'second' and 'third' were each written after a source freeze and run once before any further change.
		const third = [
			['(a + b) * (a + K1)', (a) => (a + b) * (a + k1)],
			['a ** 2 + K1', (a) => a ** 2n + k1],
			['a - a / (K2 + 1)', (a) => a - a / (k2 + 1n)],
			['(a * K1) / K2 * K3', (a) => ((a * k1) / k2) * k3],
			['(a + a / K2) * K1', (a) => (a + a / k2) * k1],
			['(a < s1 ? a * K1 : a * K1 + s0)', (a) => (a < s1 ? a * k1 : a * k1 + s0)],
			['((a + 31) / 32) * K1', (a) => ((a + 31n) / 32n) * k1],
		]
		const [left, evalLeft] = pick(
			shapes === 'third'
				? third
				: shapes === 'second'
					? [
							['a * s0 + a', (a) => a * s0 + a],
							['(a > s0 ? a : s0) * K1', (a) => max(a, s0) * k1],
							['uint256(uint32(a)) * K1 + s0', (a) => a * k1 + s0],
							['a / K2 * K1', (a) => (a / k2) * k1],
							['a * (a + K1)', (a) => a * (a + k1)],
							['(a >> 1) + s0', (a) => (a >> 1n) + s0],
							['uint256(int256(a) * int256(K1)) + K2', (a) => a * k1 + k2],
							['a * 1e18 / (s0 + 1)', (a) => (a * 10n ** 18n) / (s0 + 1n)],
						]
					: [
							['a * K1 + s0', (a) => a * k1 + s0],
							['(a * K1 + s0) / K2', (a) => (a * k1 + s0) / k2],
							['a + m[msg.sender] * K1', (a) => a + m * k1],
							['(a + s0) * K1 / K2', (a) => ((a + s0) * k1) / k2],
							['a * a / K2 + s0', (a) => (a * a) / k2 + s0],
							['(a << 3) + s0', (a) => (a << 3n) + s0],
						],
		)
		const [right, evalRight] = pick([
			['b * K3 + s1', () => b * k3 + s1],
			['uint256(s1) + K3', () => s1 + k3],
			['m[msg.sender] + b * b', () => m + b * b],
			['(b + s1) * K3 / K2 + s0', () => ((b + s1) * k3) / k2 + s0],
		])
		const holds = (a) => evalLeft(a) <= evalRight()
		if (!holds(0n)) {
			i--
			continue
		}
		let lo = 0n
		let hi = 1n << 40n
		while (hi - lo > 1n) {
			const mid = (lo + hi) / 2n
			holds(mid) ? (lo = mid) : (hi = mid)
		}
		const now = lo + int(1, 5000)
		const style = pick(['bare', 'text', 'opaque', 'args'])
		const check = `${left} <= ${right}`
		const guard = {
			bare: `require(${check});`,
			text: `require(${check}, "LIMIT");`,
			opaque: `if (!(${check})) revert Bad();`,
			args: `if (${left} > ${right}) revert Over(a, b);`,
		}[style]
		const nested = random() < 0.5
		const swallow = nested && random() < 0.5
		const noise = random() < 0.4
		const width = pick(['uint256', 'uint64', 'uint128'])
		source += `contract R${i} { error Bad(); error Over(uint256 a, uint256 b); ${width} s0 = ${s0}; ${width} s1 = ${s1}; uint256 constant K1 = ${k1}; uint256 constant K2 = ${k2}; uint256 constant K3 = ${k3}; mapping(address => uint256) m;
 function seed(address who) external { m[who] = ${m}; }
 function f(uint256 a, uint256 b, Noise z) public returns (uint256) { ${noise ? 'try z.fail() {} catch {}' : 'z;'} ${guard} return a + b; } }
contract W${i} { error Failed(); R${i} r; constructor(R${i} x) { r = x; }
 function f(uint256 a, uint256 b, Noise z) external { ${swallow ? `(bool ok,) = address(r).call(abi.encodeCall(R${i}.f, (a, b, z))); if (!ok) revert Failed();` : 'r.f(a, b, z);'} } }\n`
		cases.push({ id: i, b, now, boundary: lo, nested, swallow, noise, style, check })
	}
	return { source: `// SPDX-License-Identifier: MIT\n${source}`, cases }
}

export async function buildRandom(chain, seed, count, options, shapes) {
	const { source, cases } = generate(seed, count, shapes)
	const c = compile({ 'Random.sol': source }, options)
	const user = chain.accounts[1]
	const noise = await chain.deploy(c.Noise)
	const contracts = { [noise]: c.Noise }
	for (const item of cases) {
		const inner = c[`R${item.id}`]
		const r = await chain.deploy(inner)
		const w = await chain.deploy(c[`W${item.id}`], [r])
		for (const who of [user, w])
			await chain.send({ to: r, data: encodeFunctionData({ abi: inner.abi, functionName: 'seed', args: [who] }) })
		contracts[r] = inner
		contracts[w] = c[`W${item.id}`]
		item.where = r
		item.name = `random ${item.id}`
		item.call = {
			from: user,
			to: item.nested ? w : r,
			data: encodeFunctionData({ abi: inner.abi, functionName: 'f', args: [item.now, item.b, noise] }),
		}
		item.facts = [String(item.now), String(item.boundary)]
		item.remedy = ['a', String(item.boundary)]
	}
	return { cases, contracts }
}
