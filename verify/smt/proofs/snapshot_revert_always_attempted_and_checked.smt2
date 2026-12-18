; snapshot_revert_always_attempted_and_checked
; withSnapshot returns or rethrows the callback outcome only after evm_revert answered `true`.
; State the callback changed is never left in place silently: a failed revert always throws.
; models: packages/actions/src/withSnapshot.js::withSnapshot
; models: packages/mcp/src/withSnapshot.js::withSnapshot
; models: packages/mcp/src/withSnapshot.js::restore
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const idValid Bool)
(declare-const runFailed Bool)
(declare-const revertThrew Bool)
(declare-const revertedTrue Bool)
(define-fun ranCallback () Bool idValid)
(define-fun revertOk () Bool (and (not revertThrew) revertedTrue))
(define-fun returnsValue () Bool (and ranCallback (not runFailed) revertOk))
(define-fun rethrowsCallbackError () Bool (and ranCallback runFailed revertOk))
(define-fun throwsRevertFailure () Bool (and ranCallback (not revertOk)))
(define-fun throwsNoSnapshot () Bool (not idValid))
(assert (not (and (=> (or returnsValue rethrowsCallbackError) revertOk) (=> (and ranCallback (not revertOk)) throwsRevertFailure) (and (or throwsNoSnapshot returnsValue rethrowsCallbackError throwsRevertFailure) (not (and throwsNoSnapshot returnsValue)) (not (and throwsNoSnapshot rethrowsCallbackError)) (not (and throwsNoSnapshot throwsRevertFailure)) (not (and returnsValue rethrowsCallbackError)) (not (and returnsValue throwsRevertFailure)) (not (and rethrowsCallbackError throwsRevertFailure))))))
(check-sat)
