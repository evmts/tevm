import { bench } from 'vitest'
import { InternalError } from '../src/ethereum/InternalErrorError.js'

const cause = Object.assign(new Error(''), { errorType: 'NativeFailure' })
const origin = new InternalError('origin', {
	docsBaseUrl: 'https://example.com',
	docsPath: '/native',
	docsSlug: 'details',
	cause: { balance: 2n ** 256n - 1n },
})
bench(
	'historical native fallback',
	() => {
		if (new InternalError('wrapper', { cause }).details !== 'NativeFailure') throw new Error('lost fallback')
	},
	{ time: 100, warmupTime: 50 },
)
bench(
	'historical wrap and serialize bigint diagnostics',
	() => {
		const wrapper = new InternalError('wrapper', { cause: origin, docsBaseUrl: 'https://wrong.invalid' })
		JSON.stringify(wrapper)
		if (!wrapper.message.includes('Docs: https://example.com/native#details')) {
			throw new Error('lost docs')
		}
	},
	{ time: 100, warmupTime: 50 },
)
