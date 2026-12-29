// Test-only package boundary used because the optional WASM package is not installed.
export const createWasmLightClient = (options) => globalThis[Symbol.for('tevm.history.lightFactory')](options)
