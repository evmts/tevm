; request_body_received_monotone
; receivedBytes strictly grows on every non-empty chunk, so an exceeded limit stays exceeded.
; models: packages/server/src/internal/getRequestBody.js::onData
; models: packages/server/src/internal/getRequestBody.js::onEnd
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const received Int)
(declare-const chunkBytes Int)
(declare-const maxBody Int)
(declare-const corrected Bool)
(define-fun delta () Int (ite corrected (- chunkBytes 2) chunkBytes))
(assert (>= received 0))
(assert (>= chunkBytes 1))
(assert (=> corrected (>= chunkBytes 3)))
(assert (not (and (>= delta 1) (=> (> received maxBody) (> (+ received delta) maxBody)))))
(check-sat)
