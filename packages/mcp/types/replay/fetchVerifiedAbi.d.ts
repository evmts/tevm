export function fetchVerifiedAbi(chainId: number, address: import("viem").Address, options?: {
    signal?: AbortSignal;
    fetch?: typeof globalThis.fetch;
}): Promise<{
    abi: import("viem").Abi;
    name?: string;
} | undefined>;
//# sourceMappingURL=fetchVerifiedAbi.d.ts.map