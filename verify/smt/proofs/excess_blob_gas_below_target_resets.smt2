; excess_blob_gas_below_target_resets
; A parent at or below the blob target never raises the pre-Osaka excess; below target Osaka resets to 0.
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
(define-fun preOsaka () Int (ite (>= (+ excess used) targetGas) (- (+ excess used) targetGas) 0))
(define-fun osaka () Int (ite (< (+ excess used) targetGas) 0 (ite reserveActive (+ excess scaled) (- (+ excess used) targetGas))))
(assert (>= excess 0))
(assert (>= used 0))
(assert (>= target 0))
(assert (>= scaled 0))
(assert (<= scaled used))
(assert (not (and (=> (<= used targetGas) (<= preOsaka excess)) (=> (< (+ excess used) targetGas) (and (= osaka 0) (= preOsaka 0))) (=> (not reserveActive) (= osaka preOsaka)))))
(check-sat)
