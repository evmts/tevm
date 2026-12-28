export function createAccessListReader(request: (method: string, params: unknown[]) => Promise<any>, block: string): (transaction: import("./types.js").ReplayTransaction) => Promise<Array<{
    address: import("viem").Address;
    storageKeys: import("viem").Hex[];
}>>;
//# sourceMappingURL=createAccessListReader.d.ts.map