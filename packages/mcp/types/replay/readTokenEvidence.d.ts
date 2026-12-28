export function readTokenEvidence(engine: Awaited<ReturnType<typeof import("./openReplayEngine.js").openReplayEngine>>, path: import("./types.js").CallFrame[], call: import("./decodeCall.js").Decoded | undefined): Promise<TokenEvidence | undefined>;
export type TokenEvidence = {
    token: string;
    owner: string;
    needed: string;
    balance: string;
    spender?: string;
    allowance?: string;
    shortOf?: "balance" | "allowance";
    replacesAllowance?: true;
};
//# sourceMappingURL=readTokenEvidence.d.ts.map