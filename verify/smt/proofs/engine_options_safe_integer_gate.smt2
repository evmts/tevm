; engine_options_safe_integer_gate
; An accepted chainId, interval, blockNumber, or historyRetention is an exact u64; cacheMb is at least 16.
; Number.isSafeInteger bounds the magnitude by 2^53 - 1, where doubles are exact.
; models: packages/node/src/resolveEngineOptions.js::validateIntegers
; models: packages/node/src/resolveEngineOptions.js::validateFullClientOptions
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const v Int)
(declare-const cacheMb Int)
(define-fun safe () Bool (and (<= (- 9007199254740991) v) (<= v 9007199254740991)))
(define-fun accepted () Bool (and safe (>= v 0)))
(define-fun cacheSafe () Bool (and (<= (- 9007199254740991) cacheMb) (<= cacheMb 9007199254740991)))
(define-fun cacheAccepted () Bool (and cacheSafe (not (< cacheMb 16))))
(assert (not (and (=> accepted (and (>= v 0) (< v 18446744073709551616))) (=> cacheAccepted (and (>= cacheMb 16) (< cacheMb 18446744073709551616))))))
(check-sat)
