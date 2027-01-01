import Std

/- Scope: abstract invariants behind two complementary full-word balance probes,
   snapshot/rollback error retention, ordered bundle accounting and log partitioning.
   This is a model proof, not a proof of JS, RPC backend or EVM refinement. -/
namespace HistoricalActions

def maskedProbe (mask pattern : Fin 256 → Bool) (i : Fin 256) : Bool :=
  mask i && pattern i

-- A packed balance mask cannot match both complementary probe words.
theorem complementary_probes_require_full_word
    (mask pattern : Fin 256 → Bool)
    (first : ∀ i, maskedProbe mask pattern i = pattern i)
    (second : ∀ i, maskedProbe mask (fun j => !(pattern j)) i = !(pattern i)) :
    ∀ i, mask i = true := by
  intro i
  have h₁ := first i
  have h₂ := second i
  unfold maskedProbe at h₁ h₂
  cases hp : pattern i <;> simp [hp] at h₁ h₂ <;> assumption

inductive Outcome (α ε : Type) where
  | ok : α → Outcome α ε
  | failed : ε → Outcome α ε
  | cleanupFailed : Option ε → ε → Outcome α ε
  deriving DecidableEq, Repr

def cleanup {α ε : Type} (work : Except ε α) (restore : Except ε Unit) : Outcome α ε :=
  match work, restore with
  | .ok value, .ok _ => .ok value
  | .error original, .ok _ => .failed original
  | .ok _, .error failure => .cleanupFailed none failure
  | .error original, .error failure => .cleanupFailed (some original) failure

theorem cleanup_preserves_original {α ε : Type} (original : ε) :
    cleanup (α := α) (.error original) (.ok ()) = .failed original := rfl

theorem cleanup_preserves_both {α ε : Type} (original failure : ε) :
    cleanup (α := α) (.error original) (.error failure) =
      .cleanupFailed (some original) failure := rfl

def restoredState (saved changed : Nat) (confirmed : Bool) : Nat :=
  if confirmed then saved else changed

theorem confirmed_rollback_restores (saved changed : Nat) :
    restoredState saved changed true = saved := rfl

def totalGas (calls : List Nat) : Nat := calls.foldr (· + ·) 0

theorem ordered_bundle_gas (a b : List Nat) :
    totalGas (a ++ b) = totalGas a + totalGas b := by
  induction a with
  | nil => simp [totalGas]
  | cons x xs ih => simp_all [totalGas, Nat.add_assoc]

def keepLog (traceTransfers isNative : Bool) : Bool := !(traceTransfers && isNative)

theorem ordinary_log_preserved (trace : Bool) : keepLog trace false = true := by
  cases trace <;> rfl

theorem pseudo_address_without_trace_preserved : keepLog false true = true := rfl

theorem injected_native_removed : keepLog true true = false := rfl

-- The actual aa/55 constants used by production satisfy the complement premise.
theorem actual_probe_words_cover_all_bits :
    (0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa : BitVec 256) |||
    (0x5555555555555555555555555555555555555555555555555555555555555555 : BitVec 256) =
    (0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff : BitVec 256) := by decide

theorem actual_probe_words_disjoint :
    (0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa : BitVec 256) &&&
    (0x5555555555555555555555555555555555555555555555555555555555555555 : BitVec 256) =
    (0 : BitVec 256) := by decide

def leftPadWord (digits : List Char) : List Char :=
  List.replicate (64 - digits.length) '0' ++ digits

theorem valid_word_padding_width (digits : List Char) (bound : digits.length ≤ 64) :
    (leftPadWord digits).length = 64 := by
  simp only [leftPadWord, List.length_append, List.length_replicate]
  omega

-- Historical ead0e332 nonce contract: smallest nonce at least the account nonce
-- and strictly above every pending nonce. Natural-number model, no JS refinement.
def nextNonce (account : Nat) : List Nat → Nat
  | [] => account
  | n :: ns => max (n + 1) (nextNonce account ns)

theorem nonce_never_precedes_account (account : Nat) (pending : List Nat) :
    account ≤ nextNonce account pending := by
  induction pending with
  | nil => exact Nat.le_refl _
  | cons n ns ih => exact Nat.le_trans ih (Nat.le_max_right _ _)

theorem nonce_exceeds_pending (account : Nat) (pending : List Nat) :
    ∀ n ∈ pending, n < nextNonce account pending := by
  induction pending with
  | nil => simp
  | cons x xs ih =>
    intro n hn
    rcases List.mem_cons.mp hn with h | h
    · subst n
      exact Nat.lt_of_lt_of_le (Nat.lt_succ_self x) (Nat.le_max_left _ _)
    · exact Nat.lt_of_lt_of_le (ih n h) (Nat.le_max_right _ _)

theorem nonce_is_minimal (account bound : Nat) (pending : List Nat)
    (ha : account ≤ bound) (hp : ∀ n ∈ pending, n < bound) :
    nextNonce account pending ≤ bound := by
  induction pending with
  | nil => exact ha
  | cons x xs ih =>
    apply Nat.max_le.mpr
    constructor
    · exact Nat.succ_le_of_lt (hp x (List.mem_cons_self))
    · exact ih (fun n hn => hp n (List.mem_cons_of_mem x hn))

-- Historical storage-read fix 1e4aa920: leading zero bytes preserve numeric value.
def decodeBytes : List Nat → Nat
  | [] => 0
  | b :: bs => b * 256 ^ bs.length + decodeBytes bs

theorem leading_zero_bytes_preserve_value (count : Nat) (bytes : List Nat) :
    decodeBytes (List.replicate count 0 ++ bytes) = decodeBytes bytes := by
  induction count with
  | zero => simp
  | succ n ih => simp [List.replicate_succ, decodeBytes, ih]

-- Null wildcard conversion retains positions; matching itself remains backend-owned.
def convertTopics (convert : α → β) (topics : List (Option α)) : List (Option β) :=
  topics.map (Option.map convert)

theorem topic_conversion_preserves_positions (convert : α → β) (topics : List (Option α)) :
    (convertTopics convert topics).length = topics.length := by
  simp [convertTopics]

theorem null_topic_preserved (convert : α → β) :
    Option.map convert none = none := rfl

end HistoricalActions
