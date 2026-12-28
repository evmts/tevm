export function classifyFailure(frame: import("./types.js").CallFrame, decoded: {
    kind: "revertString" | "panic" | "customError";
    text: string;
} | undefined): {
    kind: FailureKind;
    text: string;
};
export function nextStep(kind: FailureKind, probes: import("./probeCauses.js").Probe[]): string;
export type FailureKind = "revertString" | "panic" | "customError" | "unknownError" | "emptyRevert" | "outOfGas" | "insufficientBalance" | "writeProtection" | "invalidOpcode" | "engineError";
//# sourceMappingURL=describeFailure.d.ts.map