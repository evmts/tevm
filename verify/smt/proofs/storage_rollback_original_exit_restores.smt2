; storage_rollback_original_exit_restores
; When withStorageRollback rethrows the callback's own error, the slot holds the saved word.
; The callback has failed. `afterRun` is whatever its writes left; the backend may drop the restore.
; models: packages/actions/src/withStorageRollback.js::withStorageRollback
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const previous (_ BitVec 256))
(declare-const afterRun (_ BitVec 256))
(declare-const attempted Bool)
(declare-const restoreThrew Bool)
(declare-const restoreStored Bool)
(define-fun afterRestore () (_ BitVec 256) (ite (and restoreStored (not restoreThrew)) previous afterRun))
(define-fun readBackMatches () Bool (= afterRestore previous))
(define-fun aggregate () Bool (and attempted (or restoreThrew (not readBackMatches))))
(define-fun original () Bool (not aggregate))
(define-fun final () (_ BitVec 256) (ite attempted afterRestore afterRun))
(assert (=> (not attempted) (= afterRun previous)))
(assert (not (=> original (= final previous))))
(check-sat)
