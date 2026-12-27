import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, it } from 'vitest'
import { InternalError } from './ethereum/InternalErrorError.js'

// Fix 6006ae8fddab; deterministic seed makes every generated case replayable.
it('preserves native fallback and explicit detail precedence for 512 seeded causes', () => {
	let seed = 0x6006ae8f
	for (let i = 0; i < 512; i++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const type = `NativeFailure${seed}`
		const cause = Object.assign(new Error(''), { errorType: type })
		expect(new InternalError('wrapper', { cause }).details).toBe(type)
		expect(new InternalError('wrapper', { cause, details: 'override' }).details).toBe('override')
		expect(new InternalError('wrapper', { cause, details: '' }).details).toBeUndefined()
		cause.message = `message${seed}`
		expect(new InternalError('wrapper', { cause }).details).toBe(cause.message)
	}
})

// Fix 421f2f11fac2: exercise both bigint details and documentation provenance.
it('preserves diagnostics through wrapper depths 1 through 32', () => {
	for (let depth = 1; depth <= 32; depth++) {
		const value = -(2n ** BigInt(depth * 8))
		const url = `https://example.com/${depth}`
		let error = new InternalError('origin', {
			docsBaseUrl: url,
			docsPath: '/native',
			docsSlug: 'diagnostic',
			cause: { value },
		})
		for (let i = 0; i < depth; i++) {
			error = new InternalError('wrapper', {
				cause: error,
				docsBaseUrl: 'https://wrong.invalid',
				docsSlug: 'wrong',
			})
		}
		expect(error.message).toContain(`Docs: ${url}/native#diagnostic`)
		expect(error.details).toBe(JSON.stringify({ value: value.toString() }))
	}
})

it('preserves signed bigint diagnostics at every bit boundary through 256 bits', () => {
	for (let bits = 0; bits <= 256; bits++) {
		for (const value of [0n, 2n ** BigInt(bits), -(2n ** BigInt(bits))]) {
			const cause = { value, nested: [value] }
			const error = new InternalError('origin', { cause })
			expect(error.details).toBe(JSON.stringify({ value: value.toString(), nested: [value.toString()] }))
			expect(cause.value).toBe(value)
			expect(error.cause).toBe(cause)
		}
	}
})

it('transports nested diagnostics over a real local HTTP connection', async () => {
	const balance = (2n ** 256n - 1n).toString()
	const original = new InternalError('origin', {
		docsBaseUrl: 'https://example.com',
		docsPath: '/native',
		docsSlug: 'details',
		cause: { balance: BigInt(balance) },
	})
	const error = new InternalError('wrapper', { cause: original })
	const server = createServer((_request, response) => {
		response.setHeader('content-type', 'application/json')
		response.end(
			JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				error,
				native: new InternalError('native', { cause: Object.assign(new Error(''), { errorType: 'NativeFailure' }) }),
			}),
		)
	})
	try {
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const address = server.address()
		if (!address || typeof address === 'string') throw new Error('missing address')
		const response = await fetch(`http://127.0.0.1:${address.port}`)
		const wire = await response.json()
		expect(wire).toMatchObject({
			jsonrpc: '2.0',
			id: 1,
			error: {
				code: -32603,
				details: JSON.stringify({ balance }),
				cause: { cause: { balance } },
			},
		})
		expect(wire).toMatchObject({
			native: { code: -32603, details: 'NativeFailure' },
			error: { message: expect.stringContaining('Docs: https://example.com/native#details') },
		})
	} finally {
		if (server.listening) {
			server.closeAllConnections()
			await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
		}
	}
})
