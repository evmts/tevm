export function netAssetChanges(transfers: ReadonlyArray<{
    token: string;
    from: string;
    to: string;
    amount: bigint;
}>): Array<{
    token: string;
    holder: string;
    delta: bigint;
}>;
//# sourceMappingURL=netAssetChanges.d.ts.map