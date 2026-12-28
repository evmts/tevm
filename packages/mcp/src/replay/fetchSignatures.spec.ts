import { encodeErrorResult, encodeFunctionData, parseAbi } from 'viem'
import { expect, it } from 'vitest'
import { fetchSignatures } from './fetchSignatures.js'

const abi = parseAbi(['error NoEdge(uint256 have, uint256 need)', 'function fill(uint256 amount)'])
const error = encodeErrorResult({ abi, errorName: 'NoEdge', args: [1n, 2n] })
const call = encodeFunctionData({ abi, functionName: 'fill', args: [5n] })

const answer = (names: Record<string, unknown>) => {
	const urls: string[] = []
	const fetch = async (url: string | URL | Request) => {
		urls.push(String(url))
		return Response.json({ ok: true, result: { function: names } })
	}
	return { urls, options: { fetch: fetch as typeof globalThis.fetch } }
}
const entry = (name: string, hasVerifiedContract = false) => ({ name, filtered: false, hasVerifiedContract })

it('names an error and a function from one request that holds only selectors', async () => {
	const { urls, options } = answer({
		[error.slice(0, 10)]: [entry('NoEdge(uint256,uint256)')],
		[call.slice(0, 10)]: [entry('fill(uint256)')],
	})
	const items = await fetchSignatures({ errors: [error], calls: [call] }, options)
	expect(items).toMatchObject([
		{ type: 'error', name: 'NoEdge' },
		{ type: 'function', name: 'fill' },
	])
	expect(urls).toEqual([expect.stringMatching(/function=0x[0-9a-f]{8},0x[0-9a-f]{8}$/)])
})

it.each([
	['has other arguments', [entry('NoEdge(uint256)')]],
	['is not a signature', [entry('NoEdge(uint256,uint256) evil'), entry('error'), entry('')]],
	['is missing', null],
])('uses no name that %s', async (_case, names) => {
	const { options } = answer({ [error.slice(0, 10)]: names })
	expect(await fetchSignatures({ errors: [error], calls: [] }, options)).toEqual([])
})

// These two signatures share the selector 0xa9059cbb.
const [real, spam] = ['transfer(address,uint256)', 'many_msg_babbage(bytes1)']
const transfer = encodeFunctionData({
	abi: parseAbi(['function transfer(address to, uint256 amount)']),
	args: ['0x00000000000000000000000000000000000000aa', 5n],
})

it('uses no name when two fit the data', async () => {
	const { options } = answer({ [transfer.slice(0, 10)]: [entry(real), entry(spam)] })
	expect(await fetchSignatures({ errors: [], calls: [transfer] }, options)).toEqual([])
})

it('prefers the name that a verified contract uses', async () => {
	const { options } = answer({ [transfer.slice(0, 10)]: [entry(spam), entry(real, true)] })
	expect(await fetchSignatures({ errors: [], calls: [transfer] }, options)).toMatchObject([{ name: 'transfer' }])
})

it('returns no names when the service fails, and asks for nothing without data', async () => {
	const fetch = async () => new Response('busy', { status: 503 })
	expect(await fetchSignatures({ errors: [error], calls: [] }, { fetch: fetch as typeof globalThis.fetch })).toEqual([])
	const { urls, options } = answer({})
	expect(await fetchSignatures({ errors: ['0x'], calls: [] }, options)).toEqual([])
	expect(urls).toEqual([])
})
