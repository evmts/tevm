; request_body_received_monotone (vacuity)
; receivedBytes strictly grows on every non-empty chunk, so an exceeded limit stays exceeded.
; models: packages/server/src/internal/getRequestBody.js::onData
; models: packages/server/src/internal/getRequestBody.js::onEnd
; expected: sat (the hypotheses are consistent)
(set-logic ALL)
(declare-const received Int)
(declare-const chunkBytes Int)
(declare-const maxBody Int)
(declare-const corrected Bool)
(define-fun delta () Int (ite corrected (- chunkBytes 2) chunkBytes))
(assert (>= received 0))
(assert (>= chunkBytes 1))
(assert (=> corrected (>= chunkBytes 3)))
(check-sat)
