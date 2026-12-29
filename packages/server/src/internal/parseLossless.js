/**
 * ES2026 JSON APIs implemented by the pinned Node runtime, ahead of the TS lib.
 * @typedef {{parse: (text: string, reviver: (key: string, value: unknown, context: {source?: string}) => unknown) => unknown; rawJSON: (text: string) => unknown}} SourceJson
 */
const sourceJson = /** @type {SourceJson} */ (/** @type {unknown} */ (JSON))

/**
 * Parse native wire numbers without converting their source tokens to binary64.
 * Keep ordinary host parsing separate: raw JSON objects must never affect host
 * subscription detection, ID validation or parameter dispatch.
 * @param {string} json
 * @returns {unknown}
 */
export const parseLossless = (json) =>
	sourceJson.parse(json, (_key, value, context) =>
		typeof value === 'number' && context.source !== undefined ? sourceJson.rawJSON(context.source) : value,
	)
