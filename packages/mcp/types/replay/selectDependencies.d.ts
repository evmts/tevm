export function selectDependencies(replayCase: import("./loadTransactionCase.js").ReplayCase, wasm: WebAssembly.Module, candidates: ReadonlyArray<Candidate>, signal?: AbortSignal): Promise<Candidate[]>;
export type AccountMap = Record<string, {
    balance?: string;
    storage?: Record<string, string>;
}>;
export type Candidate = {
    transaction: import("./types.js").ReplayTransaction;
};
//# sourceMappingURL=selectDependencies.d.ts.map