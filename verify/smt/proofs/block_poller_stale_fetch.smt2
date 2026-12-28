; block_poller_stale_fetch
; Even a successful block response cannot advance the cursor or emit after listener loss or replacement.
; The cursor is the one immediately before awaiting the block, including any clamp.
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
(assert (>= cursor 0))
(assert (< cursor after))
(assert (<= (- after cursor) 64))
(assert returned)
(assert nonNull)
(assert (or (not (= current subscription)) (not listening)))
(assert (not (and (not emit) (= saved cursor))))
(check-sat)
