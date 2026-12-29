import Std

namespace RuntimeHistory

/-- Guard decision on the raw input, before C-string conversion. -/
def blocked (bytes : List Nat) : Bool := bytes.contains 0

theorem nul_blocks (before after : List Nat) : blocked (before ++ 0 :: after) = true := by
  simp [blocked]

theorem safe_append (left right : List Nat) :
    blocked (left ++ right) = (blocked left || blocked right) := by
  simp [blocked]

/-- Repair count models an addon batch with exactly the ordinary replies already present.
    Notifications do not contribute a reply; missing invalid envelopes do. -/
def repairedCount (ordinary invalid present : Nat) : Nat :=
  ordinary + present + (invalid - present)

theorem repair_complete (ordinary invalid present : Nat) (h : present ≤ invalid) :
    repairedCount ordinary invalid present = ordinary + invalid := by
  unfold repairedCount
  omega

theorem repair_idempotent (ordinary invalid : Nat) :
    repairedCount ordinary invalid invalid = ordinary + invalid := by
  simp [repairedCount]

inductive Phase where
  | reading | executing | ended
  deriving BEq, Repr

structure Host where
  phase : Phase
  deadline : Bool
  pending : Nat
  replies : List Nat
  deriving BEq, Repr

def finishBody (s : Host) : Host := { s with phase := .executing, deadline := false }
def timeout (s : Host) : Host := if s.deadline then { s with phase := .ended } else s

theorem execution_ignores_read_timeout (s : Host) : timeout (finishBody s) = finishBody s := by
  simp [timeout, finishBody]

/-- Half-close waits for the queue; one completion appends one exact abstract wire token. -/
def complete (s : Host) (wire : Nat) : Host :=
  { s with pending := s.pending - 1, replies := s.replies ++ [wire] }

def drain (s : Host) (wires : List Nat) : Host := wires.foldl complete s

theorem drain_append (s : Host) (left right : List Nat) :
    drain s (left ++ right) = drain (drain s left) right := by
  simp [drain, List.foldl_append]

theorem drain_preserves_order (s : Host) (wires : List Nat) :
    (drain s wires).replies = s.replies ++ wires := by
  induction wires generalizing s with
  | nil => simp [drain]
  | cons head tail ih =>
    simpa [drain, List.foldl_cons, complete, List.append_assoc] using ih (complete s head)

/-- Cleanup outcome cannot replace a retained initial error, including false/null-like payloads. -/
def retainFailure {Error Cleanup : Type} (initial : Error) (_cleanup : Except Cleanup Unit) : Error := initial

theorem initial_failure_survives {Error Cleanup : Type} (initial : Error) (cleanup : Except Cleanup Unit) :
    retainFailure initial cleanup = initial := rfl

/-- At-most-once mutations: only an unsupported capability probe permits sync fallback. -/
inductive Outcome where
  | success | unsupported | failed
  deriving BEq

def fallback (outcome : Outcome) : Bool := outcome == .unsupported

theorem ordinary_failure_no_replay : fallback .failed = false := rfl

theorem drain_pending (s : Host) (wires : List Nat) :
    (drain s wires).pending = s.pending - wires.length := by
  induction wires generalizing s with
  | nil => simp [drain]
  | cons head tail ih =>
    have h := ih (complete s head)
    simpa [drain, List.foldl_cons, complete, Nat.sub_sub, Nat.add_comm] using h

structure LightState (Error : Type) where
  closed : Bool
  failure : Option Error

inductive Observation (Error : Type) where
  | closed | ready | failed (error : Error)
  deriving BEq

def observeLight {Error : Type} (s : LightState Error) : Observation Error :=
  if s.closed then .closed else
    match s.failure with
    | none => .ready
    | some error => .failed error

/-- Retaining a failed sync does not mark the client explicitly closed. -/
def syncFailed {Error : Type} (s : LightState Error) (error : Error) : LightState Error :=
  { s with failure := some error }

theorem sync_error_remains_observable {Error : Type} (s : LightState Error) (error : Error)
    (isOpen : s.closed = false) : observeLight (syncFailed s error) = .failed error := by
  simp [observeLight, syncFailed, isOpen]

theorem explicit_close_dominates {Error : Type} (s : LightState Error) :
    observeLight { s with closed := true } = .closed := by
  simp [observeLight]

end RuntimeHistory

open RuntimeHistory

def main : IO Unit := do
  for invalid in List.range 33 do
    for present in List.range (invalid + 1) do
      IO.println s!"repair,{invalid},{present},{repairedCount 1 invalid present}"
  for n in List.range 128 do
    let before := List.replicate n 65
    IO.println s!"nul,{n},{blocked (before ++ [0, 66])}"

#print axioms RuntimeHistory.nul_blocks
#print axioms RuntimeHistory.safe_append
#print axioms RuntimeHistory.repair_complete
#print axioms RuntimeHistory.repair_idempotent
#print axioms RuntimeHistory.execution_ignores_read_timeout
#print axioms RuntimeHistory.drain_append
#print axioms RuntimeHistory.drain_preserves_order
#print axioms RuntimeHistory.initial_failure_survives
#print axioms RuntimeHistory.ordinary_failure_no_replay

#print axioms RuntimeHistory.drain_pending
#print axioms RuntimeHistory.sync_error_remains_observable
#print axioms RuntimeHistory.explicit_close_dominates
