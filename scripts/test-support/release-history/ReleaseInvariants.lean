import Std

/- Specifications for release guards, not an equivalence proof of JavaScript,
   npm, filesystem atomicity, or cryptographic integrity. JS tests supply the
   implementation connection with positive/negative and differential cases. -/
namespace ReleaseHistory
structure Artifact where
  name : String
  version : String
  integrity : String
  deriving DecidableEq

def accepted (tested served : Artifact) : Prop :=
  tested.name = served.name ∧ tested.version = served.version ∧ tested.integrity = served.integrity

theorem accepted_exactly (tested served : Artifact) : accepted tested served ↔ tested = served := by
  cases tested
  cases served
  simp [accepted, Artifact.mk.injEq]

theorem mismatched_integrity_rejected (tested served : Artifact)
    (different : tested.integrity ≠ served.integrity) : ¬ accepted tested served := by
  intro h
  exact different h.2.2

-- A rank is a publish-layer index. Every runtime dependency must have lower rank.
def ordered (rank : Nat → Nat) (consumer dependency : Nat) : Prop := rank dependency < rank consumer

theorem no_self_dependency (rank : Nat → Nat) (a : Nat) : ¬ ordered rank a a := by
  exact Nat.lt_irrefl _

theorem no_mutual_dependency (rank : Nat → Nat) (a b : Nat)
    (ab : ordered rank a b) : ¬ ordered rank b a := by
  intro ba
  exact Nat.lt_irrefl _ (Nat.lt_trans ab ba)

theorem dependency_chain (rank : Nat → Nat) (a b c : Nat)
    (ab : ordered rank a b) (bc : ordered rank b c) : ordered rank a c := by
  exact Nat.lt_trans bc ab

-- Polling keeps only still-missing candidates; a completed artifact is not retried.
def retry (missing : Nat → Bool) (pending : List Nat) := pending.filter missing

theorem retry_subset (missing : Nat → Bool) (pending : List Nat) (a : Nat)
    (h : a ∈ retry missing pending) : a ∈ pending := by
  exact (List.mem_filter.mp h).1

theorem completed_not_retried (missing : Nat → Bool) (pending : List Nat) (a : Nat)
    (done : missing a = false) : a ∉ retry missing pending := by
  intro h
  have yes := (List.mem_filter.mp h).2
  simp [done] at yes

-- Shared cached failures must remain the same failure for every dependent.
def cachedFailures (consumers : List String) (error : String) := consumers.map (fun name => (name, error))
theorem every_dependent_keeps_error (consumers : List String) (error name : String)
    (h : name ∈ consumers) : (name, error) ∈ cachedFailures consumers error := by
  exact List.mem_map.mpr ⟨name, h, rfl⟩
end ReleaseHistory
