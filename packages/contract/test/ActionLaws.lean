/-!
Payload specification for contract action builders. These theorems concern the
model below; historicalFormal.spec.ts checks production outputs against its
compiled finite boundary matrix. This does not verify JavaScript semantics,
address checksumming, ABI serialization, or EVM execution.
-/
structure Spec where
  address : Option Nat
  code : Option Nat
  deriving DecidableEq, Repr

def withAddress (s : Spec) (a : Nat) : Spec := { s with address := some a }
def withCode (s : Spec) (c : Nat) : Spec := { s with code := some c }

theorem clone_commutes (s : Spec) (a c : Nat) :
    withCode (withAddress s a) c = withAddress (withCode s c) a := by rfl

theorem address_last_wins (s : Spec) (a b : Nat) :
    withAddress (withAddress s a) b = withAddress s b := by rfl

theorem code_preserves_address (s : Spec) (c : Nat) :
    (withCode s c).address = s.address := by rfl

def argsField (args : List Nat) : Option (List Nat) :=
  match args with
  | [] => none
  | head :: tail => some (head :: tail)

theorem no_args_omitted : argsField [] = none := by rfl

theorem nonempty_args_retained (head : Nat) (tail : List Nat) :
    argsField (head :: tail) = some (head :: tail) := by rfl

structure Event where
  name : Nat
  abi : List Nat
  address : Option Nat
  fromBlock : Nat
  deriving DecidableEq

def bindEvent (name : Nat) (abi : List Nat) (address : Option Nat) (caller : Event) : Event :=
  { caller with name := name, abi := abi, address := address.or caller.address }

theorem event_identity_protected (name : Nat) (abi : List Nat)
    (address : Option Nat) (caller : Event) :
    (bindEvent name abi address caller).name = name ∧
    (bindEvent name abi address caller).abi = abi ∧
    (bindEvent name abi address caller).address = address.or caller.address ∧
    (bindEvent name abi address caller).fromBlock = caller.fromBlock := by
  exact ⟨rfl, rfl, rfl, rfl⟩

def present (x : Option Nat) : Nat := if x.isSome then 1 else 0

def payloadMask (s : Spec) (args : List Nat) : Nat :=
  3 * present s.address + 4 * present s.code +
    (if (argsField args).isSome then 8 else 0)

theorem zero_code_is_present (a : Option Nat) :
    present ({ address := a, code := some 0 } : Spec).code = 1 := by rfl


structure Method where
  name : Nat
  mutability : Nat
  deriving DecidableEq

def readGroup (name : Nat) (methods : List Method) : List Method :=
  methods.filter (fun method => method.name == name && method.mutability < 2)

theorem read_group_exact (name : Nat) (methods : List Method) (method : Method) :
    method ∈ readGroup name methods ↔
    method ∈ methods ∧ method.name = name ∧ method.mutability < 2 := by
  simp [readGroup]

def writeGroup (name : Nat) (methods : List Method) : List Method :=
  methods.filter (fun method => method.name == name && 2 ≤ method.mutability && method.mutability < 4)

theorem write_group_exact (name : Nat) (methods : List Method) (method : Method) :
    method ∈ writeGroup name methods ↔
    method ∈ methods ∧ method.name = name ∧ 2 ≤ method.mutability ∧ method.mutability < 4 := by
  simp [writeGroup, and_assoc]

theorem custom_errors_preserved (functions errors : List Nat) (error : Nat)
    (present : error ∈ errors) : error ∈ functions ++ errors := by
  exact List.mem_append_right functions present

-- Enumerate absence, present zero, and present nonzero independently. Numeric
-- zero models the payload value, not absence. JS uses actual addresses/hex code.
def values : List (Option Nat) := [none, some 0, some 1]

def main : IO Unit := do
  for ai in List.range 3 do
    for ci in List.range 3 do
      for n in List.range 3 do
        let s : Spec := { address := values[ai]!, code := values[ci]! }
        IO.println s!"{ai},{ci},{n},{payloadMask s (List.replicate n 0)}"

/- 23bb9d3b551b0bf08668f1c3bb4f4a8a782eddf9: classification must partition
   read and write groups, including when overload names coincide. -/
theorem read_write_disjoint (name : Nat) (methods : List Method) (method : Method)
    (hread : method ∈ readGroup name methods) :
    method ∉ writeGroup name methods := by
  intro hwrite
  have hr := (read_group_exact name methods method).mp hread
  have hw := (write_group_exact name methods method).mp hwrite
  omega

/- ca2e4c3a334c89573a8e242228e0fbe87590cf97: grouping retains every
   same-name event rather than selecting only the last overload. -/
def eventGroup (name : Nat) (events : List Event) : List Event :=
  events.filter (fun event => event.name == name)

theorem event_group_exact (name : Nat) (events : List Event) (event : Event) :
    event ∈ eventGroup name events ↔ event ∈ events ∧ event.name = name := by
  simp [eventGroup]

theorem event_group_append (name : Nat) (left right : List Event) :
    eventGroup name (left ++ right) = eventGroup name left ++ eventGroup name right := by
  simp [eventGroup, List.filter_append]
