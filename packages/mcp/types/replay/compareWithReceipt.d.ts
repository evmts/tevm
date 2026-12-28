export function compareWithReceipt(outcome: import("./types.js").ReplayOutcome, receipt: {
    status: string;
    gasUsed: string;
    logs: Array<{
        topics: string[];
        data: string;
        address: string;
    }>;
} | undefined): {
    level: import("./types.js").Fidelity;
    detail: string;
};
//# sourceMappingURL=compareWithReceipt.d.ts.map