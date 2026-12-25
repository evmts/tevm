// Held-out user tasks: calls and gas estimates that depend on execution rules. Apart from the opcodes
// themselves they share no code or thresholds with the probe, and several test rules it never observes.
import { createHash, generateKeyPairSync, sign } from 'node:crypto'

const RETURN_TOP = '60005260206000f3'
const p256Input = () => {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
	const message = Buffer.from('held-out')
	const { x = '', y = '' } = publicKey.export({ format: 'jwk' })
	const signature = sign('sha256', message, { key: privateKey, dsaEncoding: 'ieee-p1363' })
	const hash = createHash('sha256').update(message).digest()
	return Buffer.concat([hash, signature, Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('hex')
}
// Public BLS12-381 G1 generator; adding infinity must return it unchanged.
const G1 = `${'0'.repeat(32)}17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb${'0'.repeat(32)}08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1`
const to = (/** @type {number} */ n) => `0x${n.toString(16).padStart(40, '0')}`

/** @type {ReadonlyArray<{ name: string, method: 'eth_call' | 'eth_estimateGas', tx: Record<string, string>, probed: boolean }>} */
export const WORKLOAD = [
	{ name: 'arithmetic (control)', method: 'eth_call', tx: { data: `0x6007600602${RETURN_TOP}` }, probed: false },
	{ name: 'keccak (control)', method: 'eth_call', tx: { data: `0x6020600020${RETURN_TOP}` }, probed: false },
	{ name: 'shifted selector', method: 'eth_call', tx: { data: `0x63deadbeef60e01b60e01c${RETURN_TOP}` }, probed: true },
	{ name: 'solc >=0.8.20 return', method: 'eth_call', tx: { data: '0x602a5f5260205ff3' }, probed: true },
	{ name: 'transient lock', method: 'eth_call', tx: { data: `0x600760035d60035c${RETURN_TOP}` }, probed: true },
	{
		name: 'overlapping mcopy',
		method: 'eth_call',
		tx: { data: '0x7f01020304050607080910111213141516171819202122232425262728293031326000526020600060085e60406000f3' },
		probed: true,
	},
	{ name: 'leading zeros', method: 'eth_call', tx: { data: `0x61ffff1e${RETURN_TOP}` }, probed: true },
	{ name: 'passkey signature', method: 'eth_call', tx: { to: to(0x100), data: `0x${p256Input()}` }, probed: true },
	{
		name: 'BLS generator + infinity',
		method: 'eth_call',
		tx: { to: to(0x0b), data: `0x${G1}${'0'.repeat(256)}` },
		probed: true,
	},
	{
		name: 'warm sload gas',
		method: 'eth_call',
		tx: { data: `0x600354505a600354505a9003${RETURN_TOP}` },
		probed: false,
	},
	{ name: 'coinbase balance gas', method: 'eth_call', tx: { data: `0x5a4131505a9003${RETURN_TOP}` }, probed: false },
	{
		name: '1100-byte modexp base',
		method: 'eth_call',
		tx: {
			to: to(5),
			data: `0x${(1100).toString(16).padStart(64, '0')}${'1'.padStart(64, '0')}${'1'.padStart(64, '0')}${'01'.repeat(1100)}0305`,
		},
		probed: false,
	},
	{
		name: 'modexp gas estimate',
		method: 'eth_estimateGas',
		tx: { to: to(5), data: `0x${'20'.padStart(64, '0').repeat(3)}${'07'.repeat(96)}` },
		probed: false,
	},
	{
		name: '64-byte transfer memo estimate',
		method: 'eth_estimateGas',
		tx: { to: to(0xbeef), data: `0x${'11'.repeat(64)}` },
		probed: false,
	},
	{
		name: '2 kB blob-less data estimate',
		method: 'eth_estimateGas',
		tx: { to: to(0xbeef), data: `0x${'11'.repeat(2000)}` },
		probed: false,
	},
	{ name: '50 kB initcode deploy', method: 'eth_estimateGas', tx: { data: `0x${'00'.repeat(50_000)}` }, probed: false },
]

/**
 * Run the workload and return each outcome: the exact result, or `error`.
 * @param {(request: any) => Promise<any>} request @param {string} [block]
 */
export const runWorkload = (request, block = 'latest') =>
	Promise.all(
		WORKLOAD.map(({ method, tx }) =>
			request({ method, params: [{ ...tx, from: to(0xcafe) }, block] }).then(
				(result) => JSON.stringify(result),
				() => 'error',
			),
		),
	)
