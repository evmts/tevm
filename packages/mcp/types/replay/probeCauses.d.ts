export function probeCauses(input: import("./types.js").ReplayInput, wasm: WebAssembly.Module, failure: {
    returnData: string;
    readsTimestamp: boolean;
    outOfFunds: boolean;
    repair?: ReturnType<typeof import("./tokenRepair.js").tokenRepair>;
}): Promise<Probe[]>;
export type Probe = {
    change: string;
    result: "succeeds" | "still reverts" | "reverts differently";
    gasUsed: string;
};
//# sourceMappingURL=probeCauses.d.ts.map