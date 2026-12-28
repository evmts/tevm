export function toBlockEnvironment(header: any, parent: any): import("./types.js").BlockEnvironment;
export function loadTransactionCase(request: (method: string, params: unknown[]) => Promise<any>, hash: import("viem").Hex, hardfork?: string): Promise<ReplayCase>;
export type Receipt = {
    status: string;
    gasUsed: string;
    effectiveGasPrice?: string;
    from: string;
    to?: string | null;
    logs: Array<{
        address: string;
        topics: string[];
        data: string;
    }>;
};
export type EarlierTransaction = {
    load: () => Promise<import("./types.js").ReplayTransaction>;
    addresses: Set<string>;
};
export type ReplayCase = {
    chainId: number;
    block: import("./types.js").BlockEnvironment;
    transaction: import("./types.js").ReplayTransaction;
    transactionHash?: import("viem").Hex;
    hardfork: string;
    alternates: string[];
    reader: ReturnType<typeof createCachedReader>;
    accessList: ReturnType<typeof createAccessListReader>;
    receipt?: Receipt;
    loadEarlier?: () => Promise<EarlierTransaction[]>;
    warnings: string[];
};
import { createCachedReader } from './createCachedReader.js';
import { createAccessListReader } from './createAccessListReader.js';
//# sourceMappingURL=loadTransactionCase.d.ts.map