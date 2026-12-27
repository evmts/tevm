-- Models the precedence rules, not JavaScript execution or JSON serialization.
-- Historical fixes: 6006ae8fddab (fallback), 421f2f11fac2 (docs provenance).
namespace HistoricalDiagnostics

def details (explicit : Option String) (message errorType : String) : String :=
  match explicit with
  | some value => value
  | none => if message = "" then errorType else message

theorem explicit_wins (value message errorType : String) :
    details (some value) message errorType = value := rfl

theorem empty_message_falls_back (errorType : String) :
    details none "" errorType = errorType := by simp [details]

theorem nonempty_message_wins (message errorType : String) (h : message ≠ "") :
    details none message errorType = message := by simp [details, h]

-- The constructor only exposes a nonempty resolved detail.
def exposed (value : String) : Option String :=
  if value = "" then none else some value

theorem empty_override_hides_fallback (message errorType : String) :
    exposed (details (some "") message errorType) = none := by
  simp [exposed, details]

structure Docs where
  base : String
  path : String
  fragment : String
  deriving DecidableEq

def wrapDocs (cause : Option Docs) (wrapper : Docs) : Docs := cause.getD wrapper

def nestDocs (origin wrapper : Docs) : Nat → Docs
  | 0 => origin
  | n + 1 => wrapDocs (some (nestDocs origin wrapper n)) wrapper

theorem complete_origin_survives (origin wrapper : Docs) (depth : Nat) :
    nestDocs origin wrapper depth = origin := by
  induction depth with
  | zero => rfl
  | succ n ih => simpa [nestDocs, wrapDocs] using ih

end HistoricalDiagnostics
