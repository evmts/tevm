; engine_options_chain_id_agreement (vacuity)
; When chainId and common.id are both accepted, the resolved chain ID equals both.
; models: packages/node/src/resolveEngineOptions.js::validateIntegers
; models: packages/node/src/resolveEngineOptions.js::resolveEngineOptions
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const chainId Int)
(declare-const commonId Int)
(declare-const hasChainId Bool)
(declare-const hasCommonId Bool)
(define-fun rejected () Bool (and hasChainId hasCommonId (not (= chainId commonId))))
(define-fun resolved () Int (ite hasChainId chainId commonId))
(assert (not rejected))
(check-sat)
