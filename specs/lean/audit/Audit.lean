import AuditProof
import EngineFsmSpec
import HostSpec
import PrimitivesSpec
import ProtocolSpec
import TransitionSpec

/-!
Build-time proof audit for all five Lean specifications. `lake build` in this directory
elaborates every specification and fails when any theorem depends on `sorryAx`, on
`native_decide`'s `Lean.ofReduceBool`, or on a user-declared axiom.
-/

#audit_proofs EngineFsm
#audit_proofs HostSpec
#audit_proofs PrimitivesSpec
#audit_proofs ProtocolSpec
#audit_proofs TransitionSpec

-- The safety theorems the SAFETY.md audit cites by name must exist as theorems.
#audit_proof TransitionSpec.Poller.poll_emits_at_most_maxReplay
#audit_proof TransitionSpec.Poller.poll_emits_consecutive
#audit_proof TransitionSpec.Poller.poll_stops_only_at_missing
#audit_proof TransitionSpec.Poller.poll_after_subscribe_baselines
#audit_proof TransitionSpec.Rpc.result_sound
#audit_proof TransitionSpec.Rpc.wrong_id_is_fault
#audit_proof TransitionSpec.Rollback.original_exit_restores
#audit_proof TransitionSpec.Rollback.aggregate_requires_attempt
