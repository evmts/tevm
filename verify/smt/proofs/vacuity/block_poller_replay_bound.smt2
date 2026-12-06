; block_poller_replay_bound (vacuity)
; After the clamp, one poll has at most MAX_BLOCK_REPLAY blocks left to emit.
; `after >= last` is the replay branch: the baseline branch returned earlier.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; models: packages/node/src/createBlockPoller.js::MAX_BLOCK_REPLAY
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const last Int)
(declare-const after Int)
(define-fun start () Int (ite (> (- after last) 64) (- after 1) last))
(assert (>= last 0))
(assert (>= after last))
(check-sat)
