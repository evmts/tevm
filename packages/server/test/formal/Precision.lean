import Std

namespace PrecisionHistory

/-- Source tokens are opaque. This model does not verify the JS parser or rawJSON. -/
inductive NumberMode where
  | native | host
  deriving BEq

def emitNumber (mode : NumberMode) (source rounded : String) : String :=
  match mode with
  | .native => source
  | .host => rounded

theorem native_keeps_source (source rounded : String) :
    emitNumber .native source rounded = source := rfl

theorem host_unchanged (source rounded : String) :
    emitNumber .host source rounded = rounded := rfl

/-- Already-dispatched chunks, including singleton native replies and host replies.
    Flattening is positional; no ID lookup or deduplication occurs. -/
def aggregate (chunks : List (List String)) : List String := chunks.flatten

theorem aggregate_append (left right : List (List String)) :
    aggregate (left ++ right) = aggregate left ++ aggregate right := by
  simp [aggregate]

theorem duplicate_replies_retained (wire : String) :
    aggregate [[wire], [], [wire]] = [wire, wire] := rfl

theorem positional_chunks (before after : List String) (host : String) :
    aggregate [before, [host], after] = before ++ [host] ++ after := by
  simp [aggregate, List.append_assoc]

/-- Policy-level models only: do not verify viem transport scheduling or wall-clock caches. -/
def attempts (retries : Nat) : Nat := retries + 1

theorem zero_retries_one_attempt : attempts 0 = 1 := rfl

def freshRead (cacheEnabled : Bool) (cached current : Nat) : Nat :=
  if cacheEnabled then cached else current

theorem disabled_cache_reads_current (cached current : Nat) :
    freshRead false cached current = current := rfl

/-- Per-poll delivery count assuming all requested blocks exist. -/
def replayCount (gap : Nat) : Nat := if gap > 64 then 1 else gap

theorem replay_bounded (gap : Nat) : replayCount gap ≤ 64 := by
  unfold replayCount
  split <;> omega

def advance (last : Nat) (available : Bool) : Nat := if available then last + 1 else last

theorem missing_does_not_advance (last : Nat) : advance last false = last := rfl

/-- A native filter finishing after close is retired instead of activated. -/
def finishFilter (closed : Bool) (live : List String) (filter : String) : List String × List String :=
  if closed then (live, [filter]) else (live ++ [filter], [])

theorem closed_filter_retired (live : List String) (filter : String) :
    finishFilter true live filter = (live, [filter]) := rfl

end PrecisionHistory

#print axioms PrecisionHistory.native_keeps_source
#print axioms PrecisionHistory.host_unchanged
#print axioms PrecisionHistory.aggregate_append
#print axioms PrecisionHistory.duplicate_replies_retained
#print axioms PrecisionHistory.positional_chunks

#print axioms PrecisionHistory.closed_filter_retired
#print axioms PrecisionHistory.replay_bounded
#print axioms PrecisionHistory.missing_does_not_advance
#print axioms PrecisionHistory.zero_retries_one_attempt
#print axioms PrecisionHistory.disabled_cache_reads_current

def main : IO Unit := do
  for source in ["9007199254740993", "-9007199254740993", "1.0000000000000001", "1e400", "1e-400", "-0"] do
    IO.println s!"token,{PrecisionHistory.emitNumber .native source "rounded"}"

  for gap in List.range 129 do
    IO.println s!"replay,{gap},{PrecisionHistory.replayCount gap}"
