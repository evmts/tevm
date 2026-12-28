export function readFailureEvidence(engine: Awaited<ReturnType<typeof import("./openReplayEngine.js").openReplayEngine>>, transaction: import("./types.js").ReplayTransaction, depth: number): Promise<{
    readsTimestamp: boolean;
    readsBlockHash: boolean;
    stoppedAt?: {
        pc: number;
        op: string;
    };
    storageReads: Array<{
        slot: import("viem").Hex;
        value: import("viem").Hex;
    }>;
}>;
//# sourceMappingURL=readFailureEvidence.d.ts.map