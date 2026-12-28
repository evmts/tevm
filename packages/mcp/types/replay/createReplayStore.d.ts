export function createReplayStore(capacity?: number): {
    add: (bundle: import("./types.js").ReplayBundle) => string;
    get: (id: string) => import("./types.js").ReplayBundle;
};
//# sourceMappingURL=createReplayStore.d.ts.map