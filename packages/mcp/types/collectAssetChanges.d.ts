export function collectAssetChanges(execution: {
    from: string;
    to?: string;
    value?: bigint;
    success: boolean;
    logs: Array<{
        address: string;
        topics: string[];
        data: string;
    }>;
}): AssetTransfer[];
export type AssetTransfer = {
    token: string;
    from: string;
    to: string;
    amount: bigint;
};
//# sourceMappingURL=collectAssetChanges.d.ts.map