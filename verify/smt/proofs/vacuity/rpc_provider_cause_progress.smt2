; rpc_provider_cause_progress (vacuity)
; Only HTTP or usable coded causes advance, consuming one unit of budget even on cycles.
; One RpcError loop body. References may alias. readable means all attempted reads succeed.
; http denotes a RpcRequestError cause. usableCode abstracts rpcCode returning a defined number.
; models: packages/jsonrpc/src/createJsonRpcFetcher.js::providerError
; models: packages/jsonrpc/src/createJsonRpcFetcher.js::rpcCode
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const depth Int)
(declare-const current Int)
(declare-const cause Int)
(declare-const readable Bool)
(declare-const http Bool)
(declare-const object Bool)
(declare-const isNull Bool)
(declare-const hasCode Bool)
(declare-const usableCode Bool)
(define-fun limit () Int 32)
(define-fun reject () Bool (and (not http) (or (not object) isNull (not hasCode) (not usableCode))))
(define-fun advance () Bool (and readable (not reject)))
(define-fun nextDepth () Int (ite advance (+ depth 1) depth))
(define-fun nextRef () Int (ite advance cause current))
(assert (>= depth 0))
(assert (< depth limit))
(check-sat)
