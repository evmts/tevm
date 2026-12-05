export function coerceAbiValue(value: unknown, parameter: AbiParameter): unknown;
export type AbiParameter = {
    type: string;
    name?: string;
    components?: ReadonlyArray<AbiParameter>;
};
//# sourceMappingURL=coerceAbiValue.d.ts.map