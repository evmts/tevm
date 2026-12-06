import Lean

/-!
`#audit_proofs Namespace` fails the build unless every theorem under `Namespace`
depends on no axiom beyond Lean's three standard ones. A `sorry` anywhere in a proof
surfaces as the axiom `sorryAx`, and `native_decide` as `Lean.ofReduceBool`, so both
fail here even when the source text hides them behind a macro.

`#audit_proof name` checks a single theorem and fails when `name` is not a theorem.
-/

open Lean Elab Command

namespace AuditProof

/-- The axioms a proof may depend on. -/
def allowedAxioms : List Name := [``propext, ``Classical.choice, ``Quot.sound]

/-- Fail when `name` depends on an axiom outside `allowedAxioms`. -/
def checkAxioms (name : Name) : CommandElabM Unit := do
  let axioms ← collectAxioms name
  for a in axioms do
    unless allowedAxioms.contains a do
      throwError "audit: {name} depends on the non-standard axiom {a}"

end AuditProof

/-- Check one theorem's axioms. -/
elab "#audit_proof " id:ident : command => do
  let name ← liftCoreM <| realizeGlobalConstNoOverloadWithInfo id
  let env ← getEnv
  match env.find? name with
  | some (.thmInfo _) => AuditProof.checkAxioms name
  | _ => throwError "audit: {name} is not a theorem"

/-- Check every theorem under a namespace, and fail when the namespace has none. -/
elab "#audit_proofs " ns:ident : command => do
  let env ← getEnv
  let root := ns.getId
  let names := env.constants.fold (init := #[]) fun acc name info =>
    match info with
    | .thmInfo _ => if root.isPrefixOf name then acc.push name else acc
    | _ => acc
  if names.isEmpty then throwError "audit: no theorem found under {root}"
  for name in names do
    AuditProof.checkAxioms name
  logInfo m!"audit: {names.size} theorem constants under {root} use only standard axioms"
