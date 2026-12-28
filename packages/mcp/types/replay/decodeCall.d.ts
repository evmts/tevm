export function decodeCall(input: import("viem").Hex, abi: import("viem").Abi): Decoded | undefined;
export function decodeError(data: import("viem").Hex, abi: import("viem").Abi): (Decoded & {
    kind: "revertString" | "panic" | "customError";
    text: string;
}) | undefined;
export type Decoded = {
    name: string;
    args: Array<{
        name: string;
        type: string;
        value: string;
    }>;
};
//# sourceMappingURL=decodeCall.d.ts.map