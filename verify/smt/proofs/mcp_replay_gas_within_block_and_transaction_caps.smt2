; mcp_replay_gas_within_block_and_transaction_caps
; Replay gas for a call that cannot be estimated fits the block and the EIP-7825 transaction cap.
; The last conjunct shows the choice is the largest admissible one.
; models: packages/mcp/src/mineCall.js::chooseGas
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const blockGasLimit Int)
(define-fun gas () Int (ite (> blockGasLimit 16777216) 16777216 blockGasLimit))
(assert (not (and (<= gas blockGasLimit) (<= gas 16777216) (or (= gas blockGasLimit) (= gas 16777216)))))
(check-sat)
