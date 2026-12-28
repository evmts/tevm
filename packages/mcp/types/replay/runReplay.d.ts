export function runReplay(bundle: import("./types.js").ReplayBundle, wasm: WebAssembly.Module | Uint8Array<ArrayBuffer>, changes?: ReplayChanges): Promise<{
    reproduced: boolean;
    differences: string[];
    missing: string[];
    outcome: import("./types.js").ReplayOutcome;
    frame: import("./types.js").CallFrame;
}>;
export type ReplayChanges = {
    gas?: import("viem").Hex;
    value?: import("viem").Hex;
    timestamp?: import("viem").Hex;
    senderBalance?: import("viem").Hex;
};
//# sourceMappingURL=runReplay.d.ts.map