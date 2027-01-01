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

-- f2d4ac43 carried creation bytes and runtime bytes separately. The legacy
-- read payload used an inverted guard for every supplied metadata field.
def legacyMask (s : Spec) (creation : Option Nat) (args : List Nat) : Nat :=
  payloadMask s args + 16 * present creation + 32 * present s.code

def invertedReadMask (s : Spec) (creation : Option Nat) (args : List Nat) : Nat :=
  3 * (1 - present s.address) + 36 * (1 - present s.code) +
    16 * (1 - present creation) + (if (argsField args).isSome then 8 else 0)

def eventMask (s : Spec) (creation : Option Nat) : Nat :=
  present s.address + 16 * present creation + 32 * present s.code

theorem inverted_read_always_differs (s : Spec) (creation : Option Nat) (args : List Nat) :
    invertedReadMask s creation args ≠ legacyMask s creation args := by
  rcases s with ⟨a, c⟩
  cases a <;> cases c <;> cases creation <;>
    simp [invertedReadMask, legacyMask, payloadMask, present] <;> omega

theorem legacy_projection (s : Spec) (creation : Option Nat) (args : List Nat) :
    legacyMask s creation args % 16 = payloadMask s args := by
  rcases s with ⟨a, c⟩
  cases a <;> cases c <;> cases creation <;> cases args <;>
    simp [legacyMask, payloadMask, present, argsField]
  all_goals omega

theorem event_creation_preserved (s : Spec) (creation : Option Nat) :
    (eventMask s creation / 16) % 2 = present creation := by
  rcases s with ⟨a, c⟩
  cases a <;> cases c <;> cases creation <;> simp [eventMask, present]
  all_goals omega

theorem event_runtime_preserved (s : Spec) (creation : Option Nat) :
    eventMask s creation / 32 = present s.code := by
  rcases s with ⟨a, c⟩
  cases a <;> cases c <;> cases creation <;> simp [eventMask, present]
  all_goals omega

-- Before 31c5f265 only the outer contract saw the runtime value.
theorem omitted_runtime_detectable (a creation : Option Nat) (runtime : Nat) :
    eventMask ⟨a, none⟩ creation ≠ eventMask ⟨a, some runtime⟩ creation := by
  intro h
  have h' := congrArg (fun mask => mask / 32) h
  change eventMask ⟨a, none⟩ creation / 32 = eventMask ⟨a, some runtime⟩ creation / 32 at h'
  rw [event_runtime_preserved, event_runtime_preserved] at h'
  contradiction

-- a809ad26. Model own properties before calling an action. An absent
-- address must omit both keys, including on creators with runtime code.
def creatorMask (s : Spec) : Nat :=
  (if s.address.isSome then 3 else 0) + (if s.code.isSome then 4 else 0)

theorem creator_destination_pair (s : Spec) :
    creatorMask s % 4 = 3 * present s.address := by
  rcases s with ⟨_ | a, _ | c⟩ <;> simp [creatorMask, present]

theorem call_preserves_creator_fields (s : Spec) (args : List Nat) :
    payloadMask s args % 8 = creatorMask s := by
  rcases s with ⟨_ | a, _ | c⟩ <;> cases args <;> simp [creatorMask, payloadMask, present, argsField]

def main : IO Unit := do
  for ai in List.range 3 do
    for ci in List.range 3 do
      for n in List.range 3 do
        let s : Spec := { address := values[ai]!, code := values[ci]! }
        let args := List.replicate n 0
        for bi in List.range 3 do
          let b := values[bi]!
          IO.println s!"{ai},{ci},{n},{payloadMask s args},{bi},{legacyMask s b args},{invertedReadMask s b args},{eventMask s b},{creatorMask s}"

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
