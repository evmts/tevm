; block_poller_retry
; A missing or thrown fetch leaves the same number first on the next poll at the same head.
; Assumes serialized polls, same baselined subscription, and cursor after clamping.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; models: packages/node/src/createBlockPoller.js::MAX_BLOCK_REPLAY
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const cursor Int)
(declare-const after Int)
(declare-const current Int)
(declare-const subscription Int)
(declare-const listening Bool)
(declare-const returned Bool)
(declare-const nonNull Bool)
(define-fun requested () Int (+ cursor 1))
(define-fun emit () Bool (and returned nonNull (= current subscription) listening))
(define-fun saved () Int (ite emit requested cursor))
(define-fun restart () Int (ite (> (- after saved) 64) (- after 1) saved))
(assert (>= cursor 0))
(assert (< cursor after))
(assert (<= (- after cursor) 64))
(assert (= current subscription))
(assert listening)
(assert (not (and returned nonNull)))
(assert (not (and (not emit) (= saved cursor) (< restart after) (= (+ restart 1) requested))))
(check-sat)
