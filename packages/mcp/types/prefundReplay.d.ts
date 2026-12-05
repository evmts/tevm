export function prefundReplay(client: import("@tevm/memory-client").MemoryClient, from: `0x${string}`, gas: string): Promise<{
    gasPrice: `0x${string}`;
    settle: (receipt: {
        gasUsed: string;
        blockNumber: string;
        effectiveGasPrice?: string;
    }) => Promise<void>;
}>;
//# sourceMappingURL=prefundReplay.d.ts.map