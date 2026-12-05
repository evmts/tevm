export function mineCall(client: import("@tevm/memory-client").MemoryClient, call: CallRequest): Promise<{
    transactionHash: `0x${string}`;
    receipt: RpcReceipt;
    returnData: string | undefined;
    callError: string | undefined;
}>;
export type CallRequest = {
    from: `0x${string}`;
    to?: `0x${string}`;
    data: `0x${string}`;
    value?: bigint;
    gas?: bigint;
};
export type RpcReceipt = {
    status: string;
    gasUsed: string;
    effectiveGasPrice?: string;
    contractAddress?: string | null;
    blockNumber: string;
    logs: Array<{
        address: string;
        topics: string[];
        data: string;
    }>;
};
//# sourceMappingURL=mineCall.d.ts.map