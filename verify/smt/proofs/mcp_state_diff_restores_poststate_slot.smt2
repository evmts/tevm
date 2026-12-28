; mcp_state_diff_restores_poststate_slot
; A diffMode slot delta is exact: it is present only for a change, and applying it gives the poststate.
; sameQuantity compares the values as integers, so the model does too.
; Visiting only the poststate keys breaks the first conjunct for a cleared slot.
; Comparing a missing key as different from zero breaks the second.
; models: packages/mcp/src/diffAccountState.js::diffAccountState
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const rawBefore Int)
(declare-const rawAfter Int)
(declare-const hasBefore Bool)
(declare-const hasAfter Bool)
(define-fun before () Int (ite hasBefore rawBefore 0))
(define-fun after () Int (ite hasAfter rawAfter 0))
(define-fun visited () Bool (or hasBefore hasAfter))
(define-fun recorded () Bool (and visited (not (= before after))))
(define-fun applied () Int (ite recorded after before))
(assert (not (and (= applied after) (= recorded (not (= before after))))))
(check-sat)
