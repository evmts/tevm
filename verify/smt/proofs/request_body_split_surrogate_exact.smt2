; request_body_split_surrogate_exact
; A surrogate pair split across two string chunks is counted as its 4 UTF-8 bytes.
; p0: bytes before the trailing high surrogate; c0: bytes after the leading low surrogate.
; models: packages/server/src/internal/getRequestBody.js::onData
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const p0 Int)
(declare-const c0 Int)
(define-fun prevBytes () Int (+ p0 3))
(define-fun chunkBytes () Int (+ 3 c0))
(define-fun counted () Int (- (+ prevBytes chunkBytes) 2))
(define-fun joined () Int (+ p0 4 c0))
(assert (>= p0 0))
(assert (>= c0 0))
(assert (not (= counted joined)))
(check-sat)
