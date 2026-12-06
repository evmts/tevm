; excess_blob_gas_no_underflow
; EIP-4844/7918 excess blob gas: the truncating subtraction runs only where it cannot truncate.
; Models the Lean reference definitions that specs/lean/protocol compares with Voltaire and the native engine.
; models: specs/lean/protocol/ProtocolSpec.lean::calcExcessBlobGasOsaka
; models: specs/lean/protocol/ProtocolSpec.lean::calcExcessBlobGasPreOsaka
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const excess Int)
(declare-const used Int)
(declare-const target Int)
(declare-const scaled Int)
(declare-const reserveActive Bool)
(define-fun targetGas () Int (* 131072 target))
(define-fun osaka () Int (ite (< (+ excess used) targetGas) 0 (ite reserveActive (+ excess scaled) (- (+ excess used) targetGas))))
(assert (>= excess 0))
(assert (>= used 0))
(assert (>= target 0))
(assert (>= scaled 0))
(assert (<= scaled used))
(assert (not (and (>= osaka 0) (<= osaka (+ excess used)))))
(check-sat)
