import { EventEmitter } from 'node:events'
import { FuzzedDataProvider } from '@jazzer.js/core'
import { ReadRequestBodyError } from '../../../packages/server/src/errors/ReadRequestBodyError.js'
import { getRequestBody } from '../../../packages/server/src/internal/getRequestBody.js'

/**
 * Coverage-guided LibFuzzer target for getRequestBody enforcing maxBodySize
 * across arbitrary UTF-8 byte splits, string chunks with split UTF-16 surrogates,
 * and pre-parsed `req.body` payloads.
 * @param {Buffer} data
 */
export async function fuzz(data) {
	if (data.length < 3) return
	const provider = new FuzzedDataProvider(data)
	const mode = provider.consumeIntegralInRange(0, 2)
	const maxBodySize = provider.consumeIntegralInRange(0, 128)
	const splitOffset = provider.consumeIntegralInRange(0, 255)
	const payload = Buffer.from(provider.consumeRemainingAsBytes())

	const req = new EventEmitter()
	req.pause = () => {}

	if (mode === 1) {
		// String chunks with an explicit split UTF-16 surrogate pair across chunk boundaries.
		const prefix = payload.subarray(0, Math.min(payload.length, splitOffset % 64)).toString('utf8')
		const suffix = payload.subarray(Math.min(payload.length, splitOffset % 64)).toString('utf8')
		const joined = `${prefix}\uD83D\uDE00${suffix}`
		const exactBytes = Buffer.byteLength(joined, 'utf8')
		const promise = getRequestBody(req, { maxBodySize })
		req.emit('data', `${prefix}\uD83D`)
		req.emit('data', `\uDE00${suffix}`)
		req.emit('end')
		const res = await promise
		if (exactBytes > maxBodySize) {
			if (!(res instanceof ReadRequestBodyError) || res.kind !== 'oversized') {
				throw new Error(`Expected oversized for split-surrogate ${exactBytes} bytes (max=${maxBodySize})`)
			}
		} else if (res !== joined) {
			throw new Error(`Split-surrogate decoded body mismatch (max=${maxBodySize})`)
		}
		return
	}

	if (mode === 2) {
		// Pre-parsed req.body path (string, Buffer, or JSON object).
		const bodyKind = splitOffset % 3
		const text = payload.toString('utf8')
		if (bodyKind === 0) {
			req.body = text
		} else if (bodyKind === 1) {
			req.body = payload
		} else {
			req.body = { text }
		}
		const expectedStr = bodyKind === 2 ? JSON.stringify(req.body) : text
		const expectedBytes = bodyKind === 1 ? payload.length : Buffer.byteLength(expectedStr, 'utf8')
		const res = await getRequestBody(req, { maxBodySize })
		if (expectedBytes > maxBodySize) {
			if (!(res instanceof ReadRequestBodyError) || res.kind !== 'oversized') {
				throw new Error(`Expected oversized for pre-parsed body (${expectedBytes} > ${maxBodySize})`)
			}
		} else if (res !== expectedStr) {
			throw new Error(`Pre-parsed body mismatch (kind=${bodyKind}, max=${maxBodySize})`)
		}
		return
	}

	// Mode 0: raw Buffer chunks split at arbitrary byte offsets.
	const decodedExpected = payload.toString('utf8')
	const promise = getRequestBody(req, { maxBodySize })
	if (payload.length > 1) {
		const cut = Math.max(1, Math.min(payload.length - 1, splitOffset % payload.length))
		req.emit('data', payload.subarray(0, cut))
		req.emit('data', payload.subarray(cut))
	} else if (payload.length === 1) {
		req.emit('data', payload)
	}
	req.emit('end')

	const res = await promise
	if (payload.length > maxBodySize) {
		if (!(res instanceof ReadRequestBodyError) || res.kind !== 'oversized') {
			throw new Error(`Expected oversized for ${payload.length} wire bytes with maxBodySize=${maxBodySize}`)
		}
	} else if (res !== decodedExpected) {
		throw new Error(`Decoded body mismatch for maxBodySize=${maxBodySize}`)
	}
}
