; mcp_state_diff_restores_poststate_slot
; A diffMode slot delta is present only for a change, and applying it gives the poststate.
; Values are integers: this assumes that BigInt parses both, where sameQuantity compares them.
; Visiting only the poststate keys breaks the first conjunct for a cleared slot.
; Comparing a missing key as different from zero breaks the second.
; models: packages/mcp/src/diffAccountState.js::diffAccountState
; models: packages/mcp/src/diffAccountState.js::sameQuantity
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
