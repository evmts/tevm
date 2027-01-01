import Lean

namespace ByteCount

-- Each element is one UTF-16 code unit. The three ordinary classes are
-- distinguished by UTF-8 length. A pending high surrogate costs three bytes
-- until a following low surrogate completes the four-byte scalar.
inductive Kind where
  | one | two | three | high | low
  deriving DecidableEq

def charge (previousHigh : Bool) : List Kind → Nat
  | [] => 0
  | x :: xs =>
    (match x with
      | .one => 1
      | .two => 2
      | .three | .high => 3
      | .low => if previousHigh then 1 else 3) + charge (x == .high) xs

def lastHigh (initial : Bool) : List Kind → Bool
  | [] => initial
  | x :: xs => lastHigh (x == .high) xs

def correction (previousHigh : Bool) : List Kind → Nat
  | .low :: _ => if previousHigh then 2 else 0
  | _ => 0

theorem concatenate (b : Bool) (xs ys : List Kind) :
    charge b (xs ++ ys) = charge b xs + charge (lastHigh b xs) ys := by
  induction xs generalizing b with
  | nil => simp [charge, lastHigh]
  | cons x xs ih => simp only [List.cons_append, charge, lastHigh, ih, Nat.add_assoc]

theorem split_pair (b : Bool) (xs : List Kind) :
    charge b xs + correction b xs = charge false xs := by
  cases xs with
  | nil => rfl
  | cons x xs =>
    cases b <;> cases x <;> simp [charge, correction] <;> omega

-- The correction is paid entirely out of the new chunk. Subtraction
-- cannot underflow, even when the chunk is a lone low surrogate.
theorem incremental (xs ys : List Kind) :
    charge false (xs ++ ys) =
      charge false xs + (charge false ys - correction (lastHigh false xs) ys) := by
  rw [concatenate]
  have h := split_pair (lastHigh false xs) ys
  omega

theorem empty_keeps_pending (b : Bool) :
    lastHigh b [] = b ∧ charge b [] = 0 := by exact ⟨rfl, rfl⟩

def alphabet : List Kind := [.one, .two, .three, .high, .low]

def words : Nat → List (List Kind)
  | 0 => [[]]
  | n + 1 => alphabet.flatMap fun x => (words n).map (x :: ·)

def vectors : IO Unit := do
  for xs in words 4 do
    IO.println (Lean.toJson ((List.range 5).map fun n => charge false (xs.take n))).compress

end ByteCount
