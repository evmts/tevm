export function readAccountState(client: import("@tevm/memory-client").MemoryClient, touched: Map<string, Set<string>>): Promise<Record<string, {
    balance: string;
    nonce: number | bigint;
    code?: string;
    storage?: Record<string, string>;
}>>;
//# sourceMappingURL=readAccountState.d.ts.map