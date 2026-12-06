; block_poller_loop_step_invariant (vacuity)
; Each loop iteration keeps start <= lastBlock <= after and strictly shrinks the remaining gap.
; `l < after` is the loop guard; `next` is the value assigned to lastBlock.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const start Int)
(declare-const l Int)
(declare-const after Int)
(define-fun next () Int (+ l 1))
(assert (<= start l))
(assert (<= l after))
(assert (< l after))
(check-sat)
