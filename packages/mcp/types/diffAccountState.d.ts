export function diffAccountState(pre: Record<string, AccountState>, post: Record<string, AccountState>): {
    pre: Record<string, AccountState>;
    post: Record<string, Partial<AccountState>>;
};
export type AccountState = {
    balance: string;
    nonce: number | bigint;
    code?: string;
    storage?: Record<string, string>;
};
//# sourceMappingURL=diffAccountState.d.ts.map