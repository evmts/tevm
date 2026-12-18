; engine_options_pq_defaults_off
; With the automatic hardfork schedule, each flag defaults to off unless explicitly enabled.
; models: packages/node/src/resolveEngineOptions.js::resolveEngineOptions
; models: packages/node/src/resolveEngineOptions.js::validateExecutionOptions
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const hardforkSet Bool)
(declare-const pqSet Bool)
(declare-const isBogota Bool)
(declare-const eipDefined Bool)
(declare-const eipValue Bool)
(declare-const preDefined Bool)
(declare-const preValue Bool)
(define-fun explicit () Bool (or hardforkSet pqSet))
(define-fun enableEip8141 () Bool (ite (and pqSet eipDefined) eipValue isBogota))
(define-fun enablePqPrecompiles () Bool (ite (and pqSet preDefined) preValue false))
(assert (=> (not hardforkSet) (not isBogota)))
(assert (not (and (=> (not explicit) (and (not enableEip8141) (not enablePqPrecompiles))) (=> (not hardforkSet) (and (= enableEip8141 (and pqSet eipDefined eipValue)) (= enablePqPrecompiles (and pqSet preDefined preValue)))))))
(check-sat)
