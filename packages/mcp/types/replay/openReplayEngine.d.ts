export function openReplayEngine({ chainId, hardfork, block, transaction, reader, earlier }: import("./types.js").ReplayInput, wasm: WebAssembly.Module | Uint8Array<ArrayBuffer>): Promise<{
    request: (method: string, params?: unknown[]) => Promise<any>;
    close: () => void;
}>;
//# sourceMappingURL=openReplayEngine.d.ts.map