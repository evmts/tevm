export function startTransaction(engine: Awaited<ReturnType<typeof import("./openReplayEngine.js").openReplayEngine>>, { authorization, ...call }: import("./types.js").ReplayTransaction): Promise<{
    call: Omit<import("./types.js").ReplayTransaction, "authorization">;
    totalGas: (gasUsed: import("viem").Hex) => import("viem").Hex;
}>;
//# sourceMappingURL=startTransaction.d.ts.map