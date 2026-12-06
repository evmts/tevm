; block_poller_branch_guard (vacuity)
; The replay branch runs only for the baselined subscription with a head at or above lastBlock.
; models: packages/node/src/createBlockPoller.js::emitBlocks
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const baselined Int)
(declare-const current Int)
(declare-const after Int)
(declare-const last Int)
(assert (not (or (not (= baselined current)) (< after last))))
(check-sat)
