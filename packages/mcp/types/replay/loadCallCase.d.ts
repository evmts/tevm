export function loadCallCase(request: (method: string, params: unknown[]) => Promise<any>, call: {
    from: import("viem").Address;
    to?: import("viem").Address;
    data: import("viem").Hex;
    value?: bigint;
    gas?: bigint;
}, options?: {
    blockNumber?: bigint;
    hardfork?: string;
}): Promise<import("./loadTransactionCase.js").ReplayCase>;
//# sourceMappingURL=loadCallCase.d.ts.map