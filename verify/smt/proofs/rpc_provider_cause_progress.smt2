; rpc_provider_cause_progress
; Only HTTP or usable coded causes advance, consuming one unit of budget even on cycles.
; One RpcError loop body. References may alias. readable means all attempted reads succeed.
; http denotes a RpcRequestError cause. usableCode abstracts rpcCode returning a defined number.
; models: packages/jsonrpc/src/createJsonRpcFetcher.js::providerError
; models: packages/jsonrpc/src/createJsonRpcFetcher.js::rpcCode
; expected: unsat (hypotheses and the negated claim have no model)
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
(assert (not (and (= advance (and readable (or http (and object (not isNull) hasCode usableCode)))) (=> advance (and (= nextRef cause) (>= (- limit nextDepth) 0) (< (- limit nextDepth) (- limit depth)))) (=> (not advance) (= nextRef current)))))
(check-sat)
