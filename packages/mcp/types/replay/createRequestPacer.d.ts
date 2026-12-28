export function createRequestPacer(): {
    run: <T>(task: () => Promise<T>) => Promise<T>;
    refused: (pauseMs: number) => void;
    limit: () => number;
};
//# sourceMappingURL=createRequestPacer.d.ts.map