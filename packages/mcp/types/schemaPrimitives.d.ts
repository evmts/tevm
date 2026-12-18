export namespace schemaPrimitives {
    export { handle };
    export { address };
    export { bytes32 };
    export { hex };
    export { storageWord };
    export { quantity };
    export { abi };
    export { jsonArgs };
    export { signature };
    export namespace contractTarget {
        export { handle as session };
        export { address };
        let abi_1: z.ZodOptional<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
        export { abi_1 as abi };
        let signature_1: z.ZodOptional<z.ZodString>;
        export { signature_1 as signature };
        export let functionName: z.ZodOptional<z.ZodString>;
        export { jsonArgs as args };
        export let from: z.ZodOptional<z.ZodString>;
        export let value: z.ZodOptional<z.ZodString>;
        export let gasLimit: z.ZodOptional<z.ZodString>;
    }
}
declare const handle: z.ZodString;
declare const address: z.ZodString;
declare const bytes32: z.ZodString;
declare const hex: z.ZodString;
declare const storageWord: z.ZodString;
declare const quantity: z.ZodString;
declare const abi: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
declare const jsonArgs: z.ZodDefault<z.ZodArray<z.ZodUnknown>>;
declare const signature: z.ZodString;
import { z } from 'zod';
export {};
//# sourceMappingURL=schemaPrimitives.d.ts.map