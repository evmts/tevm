export function simulateBundle(client: import("@tevm/memory-client").MemoryClient, input: {
    calls: BundleCall[];
    stopOnRevert: boolean;
}): Promise<Record<string, unknown>>;
export type BundleCall = {
    to?: `0x${string}`;
    from?: `0x${string}`;
    data?: `0x${string}`;
    abi?: ReadonlyArray<unknown>;
    signature?: string;
    functionName?: string;
    args: unknown[];
    value?: string;
    gasLimit?: string;
};
//# sourceMappingURL=simulateBundle.d.ts.map