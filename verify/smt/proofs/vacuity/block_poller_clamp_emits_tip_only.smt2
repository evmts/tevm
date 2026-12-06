; block_poller_clamp_emits_tip_only (vacuity)
; A gap above MAX_BLOCK_REPLAY replays exactly the tip block, and `after - 1n` is not negative.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; models: packages/node/src/createBlockPoller.js::MAX_BLOCK_REPLAY
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const last Int)
(declare-const after Int)
(define-fun start () Int (ite (> (- after last) 64) (- after 1) last))
(assert (>= last 0))
(assert (> (- after last) 64))
(check-sat)
