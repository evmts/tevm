; engine_options_chain_id_agreement
; When chainId and common.id are both accepted, the resolved chain ID equals both.
; models: packages/node/src/resolveEngineOptions.js::validateIntegers
; models: packages/node/src/resolveEngineOptions.js::resolveEngineOptions
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const chainId Int)
(declare-const commonId Int)
(declare-const hasChainId Bool)
(declare-const hasCommonId Bool)
(define-fun rejected () Bool (and hasChainId hasCommonId (not (= chainId commonId))))
(define-fun resolved () Int (ite hasChainId chainId commonId))
(assert (not rejected))
(assert (not (and (=> hasChainId (= resolved chainId)) (=> (and hasCommonId hasChainId) (= resolved commonId)) (=> (and hasCommonId (not hasChainId)) (= resolved commonId)))))
(check-sat)
