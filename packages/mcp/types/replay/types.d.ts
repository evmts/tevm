import type { Abi, Address, Hex } from 'viem';
/** Balance, nonce and code of one account. */
export type AccountState = {
    balance: Hex;
    nonce: Hex;
    code: Hex;
};
/** Account plus the storage slots a replay needs. Zero-valued slots are listed, because absent means unknown. */
export type ReplayAccount = AccountState & {
    storage: Record<Hex, Hex>;
};
/** Reads chain state as it was before the first transaction of the replayed block. */
export type StateReader = {
    account: (address: Address) => Promise<AccountState>;
    storage: (address: Address, slot: Hex) => Promise<Hex>;
};
/** Block values visible to a contract. */
export type BlockEnvironment = {
    number: Hex;
    timestamp: Hex;
    coinbase: Address;
    gasLimit: Hex;
    baseFeePerGas: Hex;
    prevRandao: Hex;
    /** Hash of block `number - 1`, returned by `BLOCKHASH`. */
    parentHash: Hex;
    /** Header fields of block `number - 1`. */
    parent: Record<string, Hex>;
};
/** Effect of EIP-7702 authorizations. `gas` is charged before the call and at most `refund` is returned after it. */
export type ReplayAuthorization = {
    gas: Hex;
    refund: Hex;
    /** Signers. Reading one of them costs the reduced price, even when its authorization had no effect. */
    warm: Address[];
    accounts: Array<{
        address: Address;
        code: Hex;
        nonce: Hex;
    }>;
};
/** The call to replay. `to` is absent for contract creation. */
export type ReplayTransaction = {
    from: Address;
    to?: Address;
    data: Hex;
    value: Hex;
    gas: Hex;
    gasPrice?: Hex;
    accessList?: Array<{
        address: Address;
        storageKeys: Hex[];
    }>;
    authorization?: ReplayAuthorization;
};
export type CallLog = {
    address: Address;
    topics: Hex[];
    data: Hex;
};
/** Geth `callTracer` frame. */
export type CallFrame = {
    type: string;
    from: Address;
    to?: Address;
    value?: Hex;
    gas: Hex;
    gasUsed: Hex;
    input: Hex;
    output?: Hex;
    error?: string;
    calls?: CallFrame[];
    logs?: CallLog[];
};
export type ReplayOutcome = {
    status: 'success' | 'reverted';
    gasUsed: Hex;
    returnData: Hex;
    logs: CallLog[];
};
/** Versioned offline replay file. It never contains the RPC URL. */
export type ReplayBundle = {
    format: 'tevm-replay';
    version: 1;
    generator: string;
    chainId: number;
    hardfork: string;
    transactionHash?: Hex;
    block: BlockEnvironment;
    transaction: ReplayTransaction;
    state: Record<Address, ReplayAccount>;
    expected: ReplayOutcome;
    /** ABIs that decoded the explanation, keyed by lowercase code address. */
    abis: Record<Address, Abi>;
    /** Verified contract names, keyed by lowercase code address. */
    names: Record<Address, string>;
    /** sha256 of the canonical JSON of every other field. */
    digest: string;
};
/** Everything needed to run a call once. */
export type ReplayInput = {
    chainId: number;
    hardfork: string;
    block: BlockEnvironment;
    transaction: ReplayTransaction;
    reader: StateReader;
    /** Transactions that will run first. */
    earlier?: ReadonlyArray<{
        transaction: ReplayTransaction;
    }>;
};
/** How closely the local run matches the mined receipt. */
export type Fidelity = 'exact' | 'outcome' | 'diverged' | 'unverified';
//# sourceMappingURL=types.d.ts.map