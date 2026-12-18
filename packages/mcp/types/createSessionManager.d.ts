export function createSessionManager(options?: SessionManagerOptions): {
    createLocal: () => Promise<{
        handle: string;
        chainId: number;
        blockNumber: bigint;
        expiresAt: string;
    }>;
    createFork: (input: {
        url: string;
        blockNumber?: string;
        chain?: "auto" | "mainnet" | "optimism" | "base";
    }) => Promise<{
        handle: string;
        chainId: number;
        blockNumber: bigint;
        expiresAt: string;
    }>;
    get: (handle: string) => import("@tevm/memory-client").MemoryClient;
    withSession: <T>(handle: string, work: (client: import("@tevm/memory-client").MemoryClient) => Promise<T>) => Promise<T>;
    close: (handle: string) => Promise<boolean>;
    closeAll: () => Promise<void>;
    size: () => number;
};
export type SessionEntry = {
    client: import("@tevm/memory-client").MemoryClient;
    expiresAt: number;
    inFlight: number;
    closing: boolean;
    tail: Promise<void>;
};
export type SessionManagerOptions = {
    idleTtlMs?: number;
    maximumSessions?: number;
    now?: () => number;
    allowPrivateForkUrls?: boolean;
    allowedForkHosts?: readonly string[];
};
//# sourceMappingURL=createSessionManager.d.ts.map