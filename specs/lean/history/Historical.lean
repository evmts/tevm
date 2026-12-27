import Lean
open Lean

/- Scoped decision models, not proofs extracted from JavaScript. The adjacent
   differential runner checks these decisions against production entry points. -/
namespace Historical

def selectedDetails (explicit : Option String) (message errorType : String) : String :=
  match explicit with
  | some value => value
  | none => if message.isEmpty && !errorType.isEmpty then errorType else message

theorem explicit_dominates (value message errorType : String) :
    selectedDetails (some value) message errorType = value := by rfl

theorem native_fallback (errorType : String) (h : errorType.isEmpty = false) :
    selectedDetails none "" errorType = errorType := by
  simp [selectedDetails, h]

def wrappedOrigin (initial : Option String) (wrappers : List String) : Option String :=
  wrappers.foldl (fun inner own => inner.or (some own)) initial

theorem origin_survives_all_wrappers (origin : String) (wrappers : List String) :
    wrappedOrigin (some origin) wrappers = some origin := by
  induction wrappers with
  | nil => rfl
  | cons own rest ih => exact ih

theorem first_wrapper_fills_missing_origin (own : String) (rest : List String) :
    wrappedOrigin none (own :: rest) = some own := by
  exact origin_survives_all_wrappers own rest

def keepLine (inFence fence importLine wrapper : Bool) : Bool :=
  fence || inFence || (!importLine && !wrapper)

theorem protected_payload_retained (importLine wrapper : Bool) :
    keepLine true false importLine wrapper = true := by
  simp [keepLine]

theorem top_import_removed (wrapper : Bool) :
    keepLine false false true wrapper = false := by
  simp [keepLine]

def nextFence (inside delimiter : Bool) : Bool := if delimiter then !inside else inside

theorem balanced_pair_restores_state (inside : Bool) :
    nextFence (nextFence inside true) true = inside := by
  cases inside <;> rfl

def candidate (changes dependencies : List Bool) : Bool := changes.all id && dependencies.all id

theorem append_candidates (a b c d : List Bool) :
    candidate (a ++ b) (c ++ d) = (candidate a c && candidate b d) := by
  simp [candidate, List.all_append]
  cases a.all id <;> cases b.all id <;> cases c.all id <;> cases d.all id <;> rfl

theorem poisoned_edge_rejected (changes dependencies : List Bool) :
    candidate changes (dependencies ++ [false]) = false := by
  simp [candidate, List.all_append]

-- 256 case records; each field has a corresponding production differential assertion.
def vector (i : Nat) : String := Id.run do
  let explicit := match i % 3 with | 0 => none | 1 => some "" | _ => some "explicit"
  let message := if i / 3 % 2 == 0 then "" else "native message"
  let errorType := if i / 6 % 2 == 0 then "" else "NativeFailure"
  let detail := selectedDetails explicit message errorType
  let known := i / 12 % 2 == 0
  let bump := i / 24 % 2 == 0
  let summary := i / 48 % 2 == 0
  let range := i / 96 % 2 == 0
  let accepted := candidate [known && bump && summary] [range]
  let depth := i % 33
  let wrappers := (List.range depth).map fun n => s!"https://wrong.invalid/{n}#wrong"
  let origin := (wrappedOrigin (some "https://diagnostics.example/origin#native") wrappers).getD ""
  let fallback := (wrappedOrigin none wrappers).getD ""
  let keep := keepLine (i % 2 == 0) (i / 2 % 2 == 0) (i / 4 % 2 == 0) (i / 8 % 2 == 0)
  return (Json.mkObj [("i", toJson i), ("details", toJson detail), ("origin", toJson origin), ("fallback", toJson fallback), ("accepted", toJson accepted), ("keep", toJson keep)]).compress
end Historical

def main : IO Unit := do
  for i in List.range 256 do
    IO.println (Historical.vector i)
