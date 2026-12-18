import type { JsonRpcRequest } from './JsonRpcRequest.js'
import type { JsonRpcResponse } from './JsonRpcResponse.js'

/** A typed JSON-RPC 2.0 procedure mapping one request to its response envelope. */
export type JsonRpcProcedure<TMethod extends string, TParams, TResult, TErrorCode extends string | number> = (
	request: JsonRpcRequest<TMethod, TParams>,
) => Promise<JsonRpcResponse<TMethod, TResult, TErrorCode>>
