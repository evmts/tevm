export function createCachedReader(source: import("./types.js").StateReader): import("./types.js").StateReader & {
    failures: string[];
    assertComplete: () => void;
    reads: () => number;
    forgetFailures: () => void;
};
//# sourceMappingURL=createCachedReader.d.ts.map