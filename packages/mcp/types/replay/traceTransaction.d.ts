export function traceTransaction(engine: Awaited<ReturnType<typeof import("./openReplayEngine.js").openReplayEngine>>, transaction: import("./types.js").ReplayTransaction): Promise<{
    frame: import("./types.js").CallFrame;
    outcome: import("./types.js").ReplayOutcome;
}>;
//# sourceMappingURL=traceTransaction.d.ts.map