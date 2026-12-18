/** JSON-RPC parse error returned for a request that contains a raw NUL byte. */
const PARSE_ERROR = '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}'

/**
 * Wrap a raw JSON-RPC dispatcher so a request containing a NUL byte gets a parse error without
 * reaching the backend. Raw NUL bytes are invalid JSON (RFC 8259), and native and WASM backends
 * receive the request as a C string, where a NUL byte truncates it.
 * @param {import('./ZevmEngine.js').ZevmBackend['rpc']} rpc Dispatcher that receives only NUL-free requests.
 * @returns {import('./ZevmEngine.js').ZevmBackend['rpc']} The guarded dispatcher.
 * @example
 * import { guardNulBytes } from './guardNulBytes.js'
 * const rpc = guardNulBytes((json) => backend.rpc(json))
 * rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId\0"}') // parse error, backend not called
 */
export const guardNulBytes = (rpc) => (json) =>
	typeof json !== 'string' || json.includes('\0') ? PARSE_ERROR : rpc(json)
