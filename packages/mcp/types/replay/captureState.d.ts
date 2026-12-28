export function captureState(engine: Awaited<ReturnType<typeof import("./openReplayEngine.js").openReplayEngine>>): {
    reader: import("./types.js").StateReader;
    state: () => Record<import("viem").Address, import("./types.js").ReplayAccount>;
};
//# sourceMappingURL=captureState.d.ts.map