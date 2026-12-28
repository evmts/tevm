; rpc_provider_http_boundary (vacuity)
; An HTTP envelope behind at most 32 traversable wrappers is reached, including at the limit.
; Normal exit on a readable chain of RpcError wrappers followed by one RpcRequestError.
; All intermediate causes permit advance. The post-loop read returns its envelope one edge farther.
; models: packages/jsonrpc/src/createJsonRpcFetcher.js::providerError
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const depth Int)
(declare-const wrappers Int)
(define-fun limit () Int 32)
(define-fun loop () Bool (and (< depth limit) (< depth wrappers)))
(define-fun returned () Int (ite (= depth wrappers) (+ depth 1) depth))
(assert (>= depth 0))
(assert (<= depth wrappers))
(assert (<= depth limit))
(assert (not loop))
(check-sat)
