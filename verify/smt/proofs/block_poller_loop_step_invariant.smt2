; block_poller_loop_step_invariant
; Each loop iteration keeps start <= lastBlock <= after and strictly shrinks the remaining gap.
; `l < after` is the loop guard; `next` is the value assigned to lastBlock.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const start Int)
(declare-const l Int)
(declare-const after Int)
(define-fun next () Int (+ l 1))
(assert (<= start l))
(assert (<= l after))
(assert (< l after))
(assert (not (and (<= start next) (<= next after) (< (- after next) (- after l)) (>= (- after next) 0))))
(check-sat)
