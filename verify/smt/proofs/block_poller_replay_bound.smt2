; block_poller_replay_bound
; After the clamp, one poll has at most MAX_BLOCK_REPLAY blocks left to emit.
; `after >= last` is the replay branch: the baseline branch returned earlier.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; models: packages/node/src/createBlockPoller.js::MAX_BLOCK_REPLAY
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const last Int)
(declare-const after Int)
(define-fun start () Int (ite (> (- after last) 64) (- after 1) last))
(assert (>= last 0))
(assert (>= after last))
(assert (not (and (<= (- after start) 64) (>= start last) (<= start after))))
(check-sat)
