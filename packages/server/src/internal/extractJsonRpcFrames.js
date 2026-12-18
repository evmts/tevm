/**
 * Test a UTF-16 code unit against ECMAScript `\s`, the set `String.prototype.trim` strips.
 * Every `\s` character is in the Basic Multilingual Plane, so a code unit decides it.
 * Space, tab, and the line terminators are tested first: they are the separators real clients send.
 * @param {number} code
 * @returns {boolean}
 */
const isJsSpace = (code) =>
	code === 32 ||
	(code >= 9 && code <= 13) ||
	(code >= 0xa0 &&
		(code === 0xa0 ||
			code === 0x1680 ||
			(code >= 0x2000 && code <= 0x200a) ||
			code === 0x2028 ||
			code === 0x2029 ||
			code === 0x202f ||
			code === 0x205f ||
			code === 0x3000 ||
			code === 0xfeff))

/**
 * Append a slice to the part buffer and update the incremental UTF-8 byte count in O(chunk) time,
 * adjusting for UTF-16 surrogate pairs split across adjacent chunks.
 * @param {{ parts: string[]; pendingBytes: number; endsHighSurrogate: boolean }} state
 * @param {string} slice
 */
const appendPart = (state, slice) => {
	if (slice.length === 0) return
	let bytes = Buffer.byteLength(slice, 'utf8')
	const first = slice.charCodeAt(0)
	if (state.endsHighSurrogate && first >= 0xdc00 && first <= 0xdfff) bytes -= 2
	const last = slice.charCodeAt(slice.length - 1)
	state.endsHighSurrogate = last >= 0xd800 && last <= 0xdbff
	state.parts.push(slice)
	state.pendingBytes += bytes
}

/**
 * Join accumulated slices into one string and reset the buffer.
 * @param {{ parts: string[]; pendingBytes: number; endsHighSurrogate: boolean }} state
 * @param {string} [tail]
 * @returns {string}
 */
const flushParts = (state, tail = '') => {
	let result
	if (state.parts.length === 0) result = tail
	else if (state.parts.length === 1 && tail === '') result = /** @type {string} */ (state.parts[0])
	else {
		if (tail !== '') state.parts.push(tail)
		result = state.parts.join('')
	}
	state.parts.length = 0
	state.pendingBytes = 0
	state.endsHighSurrogate = false
	return result
}

/**
 * Advance container-framing state over `chunk` starting at `index`.
 * Returns the index of the closing brace/bracket, or `-1` if the container spans further chunks.
 * @param {{ depth: number; inString: boolean; escaped: boolean }} state
 * @param {string} chunk
 * @param {number} start
 * @returns {number}
 */
const scanContainer = (state, chunk, start) => {
	for (let i = start; i < chunk.length; i++) {
		const code = chunk.charCodeAt(i)
		if (state.inString) {
			if (state.escaped) state.escaped = false
			else if (code === 92 /* '\\' */) state.escaped = true
			else if (code === 34 /* '"' */) state.inString = false
			continue
		}
		if (code === 34 /* '"' */) state.inString = true
		else if (code === 123 /* '{' */ || code === 91 /* '[' */) state.depth++
		else if (code === 125 /* '}' */ || code === 93 /* ']' */) {
			state.depth--
			if (state.depth === 0) return i
		}
	}
	return -1
}

/**
 * Creates an incremental JSON-RPC frame extractor for streaming IPC connections.
 * Scans each incoming chunk directly without concatenating into a growing string, keeping
 * multi-chunk framing and remaining-byte tracking strictly O(N) in V8.
 *
 * @returns {{ push: (chunk: string) => Array<string>, remaining: () => string, remainingBytes: () => number }}
 */
export const createJsonRpcFrameExtractor = () => {
	/** @type {'idle' | 'container' | 'line'} */
	let mode = 'idle'
	const state = {
		depth: 0,
		inString: false,
		escaped: false,
		parts: /** @type {string[]} */ ([]),
		pendingBytes: 0,
		endsHighSurrogate: false,
	}

	return {
		/** @param {string} chunk */
		push(chunk) {
			/** @type {Array<string>} */
			const frames = []
			let index = 0
			const len = chunk.length

			while (index < len) {
				if (mode === 'line') {
					const nl = chunk.indexOf('\n', index)
					if (nl === -1) {
						appendPart(state, chunk.slice(index))
						return frames
					}
					frames.push(flushParts(state, chunk.slice(index, nl)).trim())
					mode = 'idle'
					index = nl + 1
					continue
				}
				if (mode === 'container') {
					const end = scanContainer(state, chunk, index)
					if (end === -1) {
						appendPart(state, chunk.slice(index))
						return frames
					}
					frames.push(flushParts(state, chunk.slice(index, end + 1)))
					mode = 'idle'
					index = end + 1
					continue
				}
				while (index < len && isJsSpace(chunk.charCodeAt(index))) index++
				if (index >= len) break
				const code = chunk.charCodeAt(index)
				if (code === 123 /* '{' */ || code === 91 /* '[' */) {
					mode = 'container'
					state.depth = 1
					state.inString = false
					state.escaped = false
					const end = scanContainer(state, chunk, index + 1)
					if (end === -1) {
						appendPart(state, chunk.slice(index))
						return frames
					}
					frames.push(chunk.slice(index, end + 1))
					mode = 'idle'
					index = end + 1
				} else {
					const nl = chunk.indexOf('\n', index)
					if (nl === -1) {
						mode = 'line'
						appendPart(state, chunk.slice(index))
						return frames
					}
					frames.push(chunk.slice(index, nl).trim())
					index = nl + 1
				}
			}
			return frames
		},
		remaining: () => (state.parts.length <= 1 ? (state.parts[0] ?? '') : state.parts.join('')),
		remainingBytes: () => state.pendingBytes,
	}
}

/**
 * Extracts complete JSON object or array frames from an IPC byte stream.
 * JSON-RPC over IPC commonly uses newlines, concatenated JSON values, or both,
 * so framing is based on balanced JSON containers while ignoring braces inside strings.
 *
 * @param {string} input - Buffered UTF-8 input from an IPC connection.
 * @returns {[frames: Array<string>, remaining: string]} Complete JSON frames and the incomplete remainder.
 * @throws {never}
 */
export const extractJsonRpcFrames = (input) => {
	const extractor = createJsonRpcFrameExtractor()
	const frames = extractor.push(input)
	return [frames, extractor.remaining()]
}
