export function compileSolidity(input: CompileInput, options?: CompileOptions): {
    contractName: string;
    sourceName: string;
    abi: Array<Record<string, unknown>>;
    bytecode: `0x${string}`;
    deployedBytecode: `0x${string}`;
    compilerVersion: string;
    warnings: string[];
};
export type CompileInput = {
    source?: string;
    sources?: Record<string, string>;
    contractName?: string;
    optimize?: boolean;
    remappings?: string[];
    projectRoot?: string;
};
export type SolcContract = {
    abi: Array<Record<string, unknown>>;
    evm?: {
        bytecode?: {
            object?: string;
            linkReferences?: Record<string, Record<string, unknown[]>>;
        };
        deployedBytecode?: {
            object?: string;
        };
    };
};
export type SolcOutput = {
    errors?: Array<{
        severity: string;
        formattedMessage: string;
    }>;
    contracts?: Record<string, Record<string, SolcContract>>;
};
export type CompileOptions = {
    allowedProjectRoots?: readonly string[];
};
export type SolcModule = {
    compile: (input: string, callbacks?: {
        import?: (path: string) => {
            contents: string;
        } | {
            error: string;
        };
    }) => string;
    version: () => string;
};
//# sourceMappingURL=compileSolidity.d.ts.map