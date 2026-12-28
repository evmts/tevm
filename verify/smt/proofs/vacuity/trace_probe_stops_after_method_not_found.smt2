; trace_probe_stops_after_method_not_found (vacuity)
; Snapshot simulation sends at most one pair of trace requests to a node without debug_traceCall.
; The last two conjuncts are corollaries of the invariant on `enabled`.
; The loop starts with enabled = requested and zero counts, which satisfies the hypotheses.
; The step preserves them, so a node where every trace is missing receives two requests in total.
; models: packages/actions/src/simulateWithSnapshot.js::simulateWithSnapshot
; models: packages/actions/src/simulateWithSnapshot.js::executeCall
; models: packages/actions/src/traceSimulateCall.js::traceSimulateCall
; models: packages/actions/src/readExecutionRevert.js::readRpcErrorCode
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const answered Int)
(declare-const missed Int)
(declare-const requests Int)
(declare-const requested Bool)
(declare-const enabled Bool)
(declare-const firstMissing Bool)
(declare-const secondMissing Bool)
(define-fun sent () Int (ite enabled 2 0))
(define-fun disables () Bool (and enabled (or firstMissing secondMissing)))
(define-fun requestsNext () Int (+ requests sent))
(define-fun enabledNext () Bool (and enabled (not disables)))
(define-fun missedNext () Int (ite disables (+ missed 1) missed))
(define-fun answeredNext () Int (ite (and enabled (not disables)) (+ answered 1) answered))
(assert (>= answered 0))
(assert (>= missed 0))
(assert (<= missed 1))
(assert (= enabled (and requested (= missed 0))))
(assert (= requests (* 2 (+ answered missed))))
(check-sat)
