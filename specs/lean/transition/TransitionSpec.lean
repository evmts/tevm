/-!
# TransitionSpec

Reference model of three host-side state transitions in TEVM's JavaScript:

* `Poller`   — `emitBlocks` in `packages/node/src/createBlockPoller.js`: which block numbers one
               poll emits, and how the baseline and replay bound move `lastBlock`.
* `Rpc`      — `parseRpcResponse` in `packages/node/src/parseRpcResponse.js`: which backend
               responses yield a result, a JSON-RPC error, or a transport fault.
* `Rollback` — `withStorageRollback` in `packages/actions/src/withStorageRollback.js`: which
               exit a failed storage write takes and what the slot holds afterwards.

`Main.lean` compiles the model into the oracle `diff-fuzz.test.mjs` compares with the live
JavaScript. Every theorem is fully proved. `../audit` checks each one's axioms at build time.
-/

namespace TransitionSpec

/-! ## Block poller -/

namespace Poller

/-- `MAX_BLOCK_REPLAY`: the largest gap replayed one block at a time. -/
def maxReplay : Nat := 64

/-- The poller's variables: `lastBlock`, `subscription`, `baselined`. -/
structure State where
  lastBlock : Nat
  subscription : Nat
  baselined : Nat
deriving Repr, DecidableEq

/-- The state a new poller starts in. -/
def init : State := ⟨0, 0, 0⟩

/-- The first `block` listener of a subscription: `subscription++`. -/
def subscribe (s : State) : State := { s with subscription := s.subscription + 1 }

/-- `if (after - lastBlock > MAX_BLOCK_REPLAY) lastBlock = after - 1n`. -/
def replayStart (last after : Nat) : Nat :=
  if after - last > maxReplay then after - 1 else last

/-- The `while (lastBlock < after)` loop. A block whose fetch returns `null` stops it.
Returns the final `lastBlock` and the emitted block numbers in order. -/
def emitLoop (avail : Nat → Bool) (after : Nat) : Nat → Nat → Nat × List Nat
  | 0, last => (last, [])
  | fuel + 1, last =>
    if last < after ∧ avail (last + 1) = true then
      ((emitLoop avail after fuel (last + 1)).1, (last + 1) :: (emitLoop avail after fuel (last + 1)).2)
    else (last, [])

/-- The loop of one poll, started at `replayStart`. -/
def replay (s : State) (after : Nat) (avail : Nat → Bool) : Nat × List Nat :=
  emitLoop avail after (after - replayStart s.lastBlock after) (replayStart s.lastBlock after)

/-- One `emitBlocks` call whose subscription does not change while it runs: `after` is the
head `eth_blockNumber` reports and `avail n` says whether block `n` can be fetched. -/
def poll (s : State) (after : Nat) (avail : Nat → Bool) : State × List Nat :=
  if s.baselined ≠ s.subscription ∨ after < s.lastBlock then
    ({ s with baselined := s.subscription, lastBlock := after }, [])
  else ({ s with lastBlock := (replay s after avail).1 }, (replay s after avail).2)

/-- `[start + 1, …, start + count]`. -/
def consecutive : Nat → Nat → List Nat
  | _, 0 => []
  | start, n + 1 => (start + 1) :: consecutive (start + 1) n

theorem emitLoop_zero_fst (avail : Nat → Bool) (after last : Nat) :
    (emitLoop avail after 0 last).1 = last := rfl

theorem emitLoop_zero_snd (avail : Nat → Bool) (after last : Nat) :
    (emitLoop avail after 0 last).2 = [] := rfl

theorem emitLoop_step (avail : Nat → Bool) (after fuel last : Nat)
    (h : last < after ∧ avail (last + 1) = true) :
    emitLoop avail after (fuel + 1) last =
      ((emitLoop avail after fuel (last + 1)).1, (last + 1) :: (emitLoop avail after fuel (last + 1)).2) := by
  rw [emitLoop]; exact ite_eq_left h

theorem emitLoop_stop (avail : Nat → Bool) (after fuel last : Nat)
    (h : ¬(last < after ∧ avail (last + 1) = true)) :
    emitLoop avail after (fuel + 1) last = (last, []) := by
  rw [emitLoop]; exact ite_eq_right h

theorem emitLoop_step_fst (avail : Nat → Bool) (after fuel last : Nat)
    (h : last < after ∧ avail (last + 1) = true) :
    (emitLoop avail after (fuel + 1) last).1 = (emitLoop avail after fuel (last + 1)).1 := by
  rw [emitLoop_step avail after fuel last h]

theorem emitLoop_step_snd (avail : Nat → Bool) (after fuel last : Nat)
    (h : last < after ∧ avail (last + 1) = true) :
    (emitLoop avail after (fuel + 1) last).2 = (last + 1) :: (emitLoop avail after fuel (last + 1)).2 := by
  rw [emitLoop_step avail after fuel last h]

theorem emitLoop_stop_fst (avail : Nat → Bool) (after fuel last : Nat)
    (h : ¬(last < after ∧ avail (last + 1) = true)) :
    (emitLoop avail after (fuel + 1) last).1 = last := by
  rw [emitLoop_stop avail after fuel last h]

theorem emitLoop_stop_snd (avail : Nat → Bool) (after fuel last : Nat)
    (h : ¬(last < after ∧ avail (last + 1) = true)) :
    (emitLoop avail after (fuel + 1) last).2 = [] := by
  rw [emitLoop_stop avail after fuel last h]

/-- The loop emits at most `fuel` blocks. -/
theorem emitLoop_length (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last, (emitLoop avail after fuel last).2.length ≤ fuel := by
  intro fuel
  induction fuel with
  | zero => intro last; rw [emitLoop_zero_snd]; exact Nat.le_refl 0
  | succ n ih =>
    intro last
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_snd avail after n last h, List.length_cons]
      exact Nat.succ_le_succ (ih (last + 1))
    · rw [emitLoop_stop_snd avail after n last h]; exact Nat.zero_le _

/-- The loop never moves `lastBlock` backward. -/
theorem emitLoop_ge (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last, last ≤ (emitLoop avail after fuel last).1 := by
  intro fuel
  induction fuel with
  | zero => intro last; rw [emitLoop_zero_fst]; exact Nat.le_refl _
  | succ n ih =>
    intro last
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_fst avail after n last h]
      exact Nat.le_trans (Nat.le_succ last) (ih (last + 1))
    · rw [emitLoop_stop_fst avail after n last h]; exact Nat.le_refl _

/-- The loop never advances `lastBlock` past the head. -/
theorem emitLoop_le_after (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last, last ≤ after → (emitLoop avail after fuel last).1 ≤ after := by
  intro fuel
  induction fuel with
  | zero => intro last hle; rw [emitLoop_zero_fst]; exact hle
  | succ n ih =>
    intro last hle
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_fst avail after n last h]
      exact ih (last + 1) h.1
    · rw [emitLoop_stop_fst avail after n last h]; exact hle

/-- The emitted numbers are exactly the consecutive run after the starting block: no block is
skipped, repeated, or reordered. -/
theorem emitLoop_consecutive (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last,
      (emitLoop avail after fuel last).2 = consecutive last ((emitLoop avail after fuel last).1 - last) := by
  intro fuel
  induction fuel with
  | zero =>
    intro last
    rw [emitLoop_zero_snd, emitLoop_zero_fst, Nat.sub_self]
    rfl
  | succ n ih =>
    intro last
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_snd avail after n last h, emitLoop_step_fst avail after n last h]
      have hge := emitLoop_ge avail after n (last + 1)
      have hsub : (emitLoop avail after n (last + 1)).1 - last
          = ((emitLoop avail after n (last + 1)).1 - (last + 1)) + 1 := by omega
      rw [hsub, consecutive, ← ih (last + 1)]
    · rw [emitLoop_stop_snd avail after n last h, emitLoop_stop_fst avail after n last h, Nat.sub_self]
      rfl

/-- Every emitted block was fetched successfully. -/
theorem emitLoop_available (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last n, n ∈ (emitLoop avail after fuel last).2 → avail n = true := by
  intro fuel
  induction fuel with
  | zero => intro last n hn; rw [emitLoop_zero_snd] at hn; cases hn
  | succ k ih =>
    intro last n hn
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_snd avail after k last h] at hn
      cases List.mem_cons.mp hn with
      | inl heq => rw [heq]; exact h.2
      | inr hm => exact ih (last + 1) n hm
    · rw [emitLoop_stop_snd avail after k last h] at hn; cases hn

/-- With enough fuel the loop stops short of the head only at a block that could not be fetched. -/
theorem emitLoop_stops_at_missing (avail : Nat → Bool) (after : Nat) :
    ∀ fuel last, after - last ≤ fuel → (emitLoop avail after fuel last).1 < after →
      avail ((emitLoop avail after fuel last).1 + 1) = false := by
  intro fuel
  induction fuel with
  | zero =>
    intro last hf hlt
    rw [emitLoop_zero_fst] at hlt
    omega
  | succ n ih =>
    intro last hf hlt
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_fst avail after n last h] at hlt ⊢
      exact ih (last + 1) (by omega) hlt
    · rw [emitLoop_stop_fst avail after n last h] at hlt ⊢
      cases hav : avail (last + 1) with
      | false => rfl
      | true => exact absurd ⟨hlt, hav⟩ h

/-- With enough fuel and every block available the loop reaches the head. -/
theorem emitLoop_reaches_head (avail : Nat → Bool) (after : Nat) (hall : ∀ n, avail n = true) :
    ∀ fuel last, after - last ≤ fuel → last ≤ after → (emitLoop avail after fuel last).1 = after := by
  intro fuel
  induction fuel with
  | zero => intro last hf hle; rw [emitLoop_zero_fst]; omega
  | succ n ih =>
    intro last hf hle
    by_cases h : last < after ∧ avail (last + 1) = true
    · rw [emitLoop_step_fst avail after n last h]
      exact ih (last + 1) (by omega) h.1
    · rw [emitLoop_stop_fst avail after n last h]
      have hnot : ¬ last < after := fun hl => h ⟨hl, hall (last + 1)⟩
      omega

theorem replayStart_ge (last after : Nat) : last ≤ replayStart last after := by
  unfold replayStart maxReplay
  by_cases h : after - last > 64
  · rw [ite_eq_left h]; omega
  · rw [ite_eq_right h]; exact Nat.le_refl _

theorem replayStart_le (last after : Nat) (hle : last ≤ after) : replayStart last after ≤ after := by
  unfold replayStart maxReplay
  by_cases h : after - last > 64
  · rw [ite_eq_left h]; omega
  · rw [ite_eq_right h]; exact hle

/-- After the clamp at most `maxReplay` blocks remain to replay. -/
theorem replayStart_gap (last after : Nat) : after - replayStart last after ≤ maxReplay := by
  unfold replayStart maxReplay
  by_cases h : after - last > 64
  · rw [ite_eq_left h]; omega
  · rw [ite_eq_right h]; omega

theorem poll_baseline (s : State) (after : Nat) (avail : Nat → Bool)
    (h : s.baselined ≠ s.subscription ∨ after < s.lastBlock) :
    poll s after avail = ({ s with baselined := s.subscription, lastBlock := after }, []) := by
  unfold poll; rw [ite_eq_left h]

theorem poll_replay (s : State) (after : Nat) (avail : Nat → Bool)
    (h : ¬(s.baselined ≠ s.subscription ∨ after < s.lastBlock)) :
    poll s after avail = ({ s with lastBlock := (replay s after avail).1 }, (replay s after avail).2) := by
  unfold poll; rw [ite_eq_right h]

/-- One poll emits at most `MAX_BLOCK_REPLAY` blocks, whatever the head and the fetch results. -/
theorem poll_emits_at_most_maxReplay (s : State) (after : Nat) (avail : Nat → Bool) :
    (poll s after avail).2.length ≤ maxReplay := by
  by_cases h : s.baselined ≠ s.subscription ∨ after < s.lastBlock
  · rw [poll_baseline s after avail h]; exact Nat.zero_le _
  · rw [poll_replay s after avail h]
    exact Nat.le_trans (emitLoop_length avail after _ _) (replayStart_gap _ _)

/-- A poll never records a block beyond the head it read. -/
theorem poll_lastBlock_le_after (s : State) (after : Nat) (avail : Nat → Bool) :
    (poll s after avail).1.lastBlock ≤ after := by
  by_cases h : s.baselined ≠ s.subscription ∨ after < s.lastBlock
  · rw [poll_baseline s after avail h]; exact Nat.le_refl _
  · rw [poll_replay s after avail h]
    have hle : s.lastBlock ≤ after := by omega
    exact emitLoop_le_after avail after _ _ (replayStart_le _ _ hle)

/-- A poll emits only blocks whose fetch succeeded. -/
theorem poll_emits_only_available (s : State) (after : Nat) (avail : Nat → Bool) (n : Nat)
    (hn : n ∈ (poll s after avail).2) : avail n = true := by
  by_cases h : s.baselined ≠ s.subscription ∨ after < s.lastBlock
  · rw [poll_baseline s after avail h] at hn; cases hn
  · rw [poll_replay s after avail h] at hn
    exact emitLoop_available avail after _ _ n hn

/-- A replaying poll emits the consecutive run from its replay start to its new `lastBlock`. -/
theorem poll_emits_consecutive (s : State) (after : Nat) (avail : Nat → Bool)
    (h : ¬(s.baselined ≠ s.subscription ∨ after < s.lastBlock)) :
    (poll s after avail).2 =
      consecutive (replayStart s.lastBlock after)
        ((poll s after avail).1.lastBlock - replayStart s.lastBlock after) := by
  rw [poll_replay s after avail h]
  exact emitLoop_consecutive avail after _ _

/-- A replaying poll that stops short of the head stopped at a block it could not fetch, so the
next poll retries that block and never skips it. -/
theorem poll_stops_only_at_missing (s : State) (after : Nat) (avail : Nat → Bool)
    (h : ¬(s.baselined ≠ s.subscription ∨ after < s.lastBlock))
    (hlt : (poll s after avail).1.lastBlock < after) :
    avail ((poll s after avail).1.lastBlock + 1) = false := by
  rw [poll_replay s after avail h] at hlt ⊢
  exact emitLoop_stops_at_missing avail after _ _ (Nat.le_refl _) hlt

/-- A replaying poll with every block available catches up to the head. -/
theorem poll_reaches_head (s : State) (after : Nat) (avail : Nat → Bool)
    (h : ¬(s.baselined ≠ s.subscription ∨ after < s.lastBlock)) (hall : ∀ n, avail n = true) :
    (poll s after avail).1.lastBlock = after := by
  rw [poll_replay s after avail h]
  have hle : s.lastBlock ≤ after := by omega
  exact emitLoop_reaches_head avail after hall _ _ (Nat.le_refl _) (replayStart_le _ _ hle)

/-- Without a reorg or a new subscription `lastBlock` never moves backward. -/
theorem poll_lastBlock_monotone (s : State) (after : Nat) (avail : Nat → Bool)
    (h : ¬(s.baselined ≠ s.subscription ∨ after < s.lastBlock)) :
    s.lastBlock ≤ (poll s after avail).1.lastBlock := by
  rw [poll_replay s after avail h]
  exact Nat.le_trans (replayStart_ge _ _) (emitLoop_ge avail after _ _)

/-- The first poll of a new subscription records the head and replays nothing mined before it. -/
theorem poll_after_subscribe_baselines (s : State) (after : Nat) (avail : Nat → Bool)
    (hinv : s.baselined ≤ s.subscription) :
    (poll (subscribe s) after avail).2 = [] ∧ (poll (subscribe s) after avail).1.lastBlock = after := by
  have h : (subscribe s).baselined ≠ (subscribe s).subscription ∨ after < (subscribe s).lastBlock := by
    left
    show s.baselined ≠ s.subscription + 1
    omega
  rw [poll_baseline (subscribe s) after avail h]
  exact ⟨rfl, rfl⟩

/-- A head below `lastBlock` (a reorg or `evm_revert`) re-baselines and emits nothing. -/
theorem poll_reorg_rebaselines (s : State) (after : Nat) (avail : Nat → Bool)
    (hlt : after < s.lastBlock) :
    (poll s after avail).2 = [] ∧ (poll s after avail).1.lastBlock = after := by
  rw [poll_baseline s after avail (Or.inr hlt)]
  exact ⟨rfl, rfl⟩

/-- `baselined ≤ subscription` is an invariant of `poll`. -/
theorem poll_preserves_invariant (s : State) (after : Nat) (avail : Nat → Bool)
    (hinv : s.baselined ≤ s.subscription) :
    (poll s after avail).1.baselined ≤ (poll s after avail).1.subscription := by
  by_cases h : s.baselined ≠ s.subscription ∨ after < s.lastBlock
  · rw [poll_baseline s after avail h]; exact Nat.le_refl _
  · rw [poll_replay s after avail h]; exact hinv

/-- `baselined ≤ subscription` is an invariant of `subscribe`. -/
theorem subscribe_preserves_invariant (s : State) (hinv : s.baselined ≤ s.subscription) :
    (subscribe s).baselined ≤ (subscribe s).subscription :=
  Nat.le_trans hinv (Nat.le_succ _)

/-! Non-vacuity: concrete polls that reach each branch and make every bound tight. -/

/-- A baselined poll three blocks behind emits exactly those three blocks. -/
theorem witness_replay : (poll ⟨5, 1, 1⟩ 8 (fun _ => true)).2 = [6, 7, 8] := by decide

/-- The replay bound is reached: a gap of 64 emits 64 blocks. -/
theorem witness_bound_tight : (poll ⟨0, 1, 1⟩ 64 (fun _ => true)).2.length = maxReplay := by decide

/-- One block past the bound emits only the tip. -/
theorem witness_clamp : (poll ⟨0, 1, 1⟩ 65 (fun _ => true)).2 = [65] := by decide

/-- A missing block stops the poll before it and is not skipped. -/
theorem witness_missing :
    poll ⟨5, 1, 1⟩ 9 (fun n => n != 7) = (⟨6, 1, 1⟩, [6]) := by decide

/-- A new subscription baselines. -/
theorem witness_baseline : poll (subscribe ⟨5, 1, 1⟩) 9 (fun _ => true) = (⟨9, 2, 2⟩, []) := by decide

/-- A reorg re-baselines. -/
theorem witness_reorg : poll ⟨9, 1, 1⟩ 4 (fun _ => true) = (⟨4, 1, 1⟩, []) := by decide

end Poller

/-! ## JSON-RPC response classification -/

namespace Rpc

/-- The `id` member of a backend response. -/
inductive RespId where
  | num (n : Nat)
  | null
  | other
deriving DecidableEq, Repr

/-- The facts `parseRpcResponse` reads from a parsed backend response. -/
structure Resp where
  /-- The value is a non-null, non-array object. -/
  isObject : Bool
  /-- `jsonrpc === '2.0'`. -/
  version2 : Bool
  id : RespId
  /-- `'result' in response`. -/
  hasResult : Bool
  /-- `'error' in response`. -/
  hasError : Bool
  /-- `error` is an object with an integer `code` and a string `message`. -/
  errorOk : Bool
deriving DecidableEq, Repr

/-- What `parseRpcResponse` does: return `result`, throw `NativeRpcError`, or throw a transport fault. -/
inductive Outcome where
  | result
  | rpcError
  | fault
deriving DecidableEq, Repr

/-- `response.id !== expectedId && !(response.id === null && hasError && !hasResult)`, negated. -/
def idAccepted (r : Resp) (expected : Nat) : Bool :=
  r.id == RespId.num expected || (r.id == RespId.null && r.hasError && !r.hasResult)

/-- `parseRpcResponse(json, expectedId)` on a response that parsed as JSON. -/
def classify (r : Resp) (expected : Nat) : Outcome :=
  if !r.isObject || !r.version2 then .fault
  else if !idAccepted r expected then .fault
  else if r.hasResult == r.hasError then .fault
  else if !r.hasError then .result
  else if r.errorOk then .rpcError
  else .fault

/-- A result reaches the caller only from a 2.0 object that answers this request's id and
carries `result` without `error`. -/
theorem result_sound (r : Resp) (expected : Nat) (h : classify r expected = .result) :
    r.isObject = true ∧ r.version2 = true ∧ r.id = .num expected ∧ r.hasResult = true ∧ r.hasError = false := by
  obtain ⟨o, v, id, hr, he, eo⟩ := r
  cases o <;> cases v <;> cases hr <;> cases he <;> cases eo <;> cases id <;>
    simp_all [classify, idAccepted] <;> (split at h <;> simp_all)

/-- Every response that satisfies those conditions yields the result. -/
theorem result_complete (r : Resp) (expected : Nat)
    (h : r.isObject = true ∧ r.version2 = true ∧ r.id = .num expected ∧ r.hasResult = true ∧ r.hasError = false) :
    classify r expected = .result := by
  obtain ⟨o, v, id, hr, he, eo⟩ := r
  obtain ⟨h1, h2, h3, h4, h5⟩ := h
  simp only at h1 h2 h3 h4 h5
  subst h1 h2 h3 h4 h5
  simp [classify, idAccepted]

/-- A JSON-RPC error is raised only from a well-formed `error` without `result`, addressed to
this request or carrying a null id. -/
theorem rpcError_sound (r : Resp) (expected : Nat) (h : classify r expected = .rpcError) :
    r.isObject = true ∧ r.version2 = true ∧ r.hasError = true ∧ r.hasResult = false ∧ r.errorOk = true ∧
      (r.id = .num expected ∨ r.id = .null) := by
  obtain ⟨o, v, id, hr, he, eo⟩ := r
  cases o <;> cases v <;> cases hr <;> cases he <;> cases eo <;> cases id <;>
    simp_all [classify, idAccepted] <;> (split at h <;> simp_all)

/-- A null id never delivers a result. -/
theorem null_id_never_result (r : Resp) (expected : Nat) (h : r.id = .null) :
    classify r expected ≠ .result := by
  intro hres
  have := (result_sound r expected hres).2.2.1
  rw [h] at this
  cases this

/-- A response addressed to another request is a transport fault, never a result or an error. -/
theorem wrong_id_is_fault (r : Resp) (expected n : Nat) (hid : r.id = .num n) (hne : n ≠ expected) :
    classify r expected = .fault := by
  obtain ⟨o, v, id, hr, he, eo⟩ := r
  simp only at hid
  subst hid
  cases o <;> cases v <;> cases hr <;> cases he <;> cases eo <;> simp_all [classify, idAccepted]

/-- A response with both or neither of `result` and `error` is a transport fault. -/
theorem result_error_exclusive (r : Resp) (expected : Nat) (h : r.hasResult = r.hasError) :
    classify r expected = .fault := by
  obtain ⟨o, v, id, hr, he, eo⟩ := r
  simp only at h
  subst h
  cases o <;> cases v <;> cases hr <;> cases eo <;> cases id <;> simp_all [classify, idAccepted]

/-! Non-vacuity: each outcome is reachable. -/

theorem witness_result : classify ⟨true, true, .num 7, true, false, false⟩ 7 = .result := by decide
theorem witness_rpcError : classify ⟨true, true, .num 7, false, true, true⟩ 7 = .rpcError := by decide
theorem witness_null_id_error : classify ⟨true, true, .null, false, true, true⟩ 7 = .rpcError := by decide
theorem witness_wrong_id : classify ⟨true, true, .num 8, true, false, false⟩ 7 = .fault := by decide
theorem witness_null_id_result : classify ⟨true, true, .null, true, false, false⟩ 7 = .fault := by decide

end Rpc

/-! ## Storage write with rollback -/

namespace Rollback

/-- How the backend treats one `anvil_setStorageAt`. -/
inductive Fault where
  /-- Stores the word. -/
  | ok
  /-- Returns `false` or throws: `write` throws and nothing is stored. -/
  | reject
  /-- Reports success but stores nothing. -/
  | drop
deriving DecidableEq, Repr

/-- How `withStorageRollback` ends. -/
inductive Exit where
  /-- The callback's value is returned. -/
  | returned
  /-- The saved word was not a 32-byte word; nothing was written. -/
  | invalidSaved
  /-- The callback's own error is rethrown. -/
  | original
  /-- An `AggregateError`: the callback failed and the slot could not be restored. -/
  | aggregate
deriving DecidableEq, Repr

/-- The callback's writes in order, stopping at the first that throws.
Returns the slot's word, whether a write threw, and whether any write was attempted. -/
def runWrites : Nat → List (Nat × Fault) → Nat × Bool × Bool
  | st, [] => (st, false, false)
  | _, (w, .ok) :: rest => ((runWrites w rest).1, (runWrites w rest).2.1, true)
  | st, (_, .reject) :: _ => (st, true, true)
  | st, (_, .drop) :: rest => ((runWrites st rest).1, (runWrites st rest).2.1, true)

/-- The restoring write of the saved word, then the read-back comparison. -/
def restoreExit (st initial : Nat) : Fault → Exit × Nat
  | .ok => (.original, initial)
  | .reject => (.aggregate, st)
  | .drop => if st = initial then (.original, st) else (.aggregate, st)

/-- One call. Reads are truthful; each write follows its `Fault`. -/
structure Scenario where
  /-- The word the slot holds before the call. -/
  initial : Nat
  /-- The first read returned a 32-byte hex word. -/
  initialValid : Bool
  /-- The callback's writes. -/
  writes : List (Nat × Fault)
  /-- The callback throws after its writes. -/
  runFails : Bool
  /-- The fault of the restoring write. -/
  restore : Fault

/-- `withStorageRollback`: the exit and the word the slot holds afterwards. -/
def run (s : Scenario) : Exit × Nat :=
  if s.initialValid = false then (.invalidSaved, s.initial)
  else if (runWrites s.initial s.writes).2.1 = false ∧ s.runFails = false then
    (.returned, (runWrites s.initial s.writes).1)
  else if (runWrites s.initial s.writes).2.2 = false then (.original, (runWrites s.initial s.writes).1)
  else restoreExit (runWrites s.initial s.writes).1 s.initial s.restore

/-- Without an attempted write the slot is unchanged. -/
theorem runWrites_not_attempted (st : Nat) (ws : List (Nat × Fault)) :
    (runWrites st ws).2.2 = false → (runWrites st ws).1 = st := by
  cases ws with
  | nil => intro _; rfl
  | cons hd tl =>
    obtain ⟨w, f⟩ := hd
    cases f <;> simp [runWrites]

theorem restoreExit_original (st initial : Nat) (f : Fault)
    (h : (restoreExit st initial f).1 = .original) : (restoreExit st initial f).2 = initial := by
  cases f with
  | ok => rfl
  | reject => simp [restoreExit] at h
  | drop =>
    by_cases heq : st = initial
    · simp [restoreExit, heq]
    · simp [restoreExit, heq] at h

/-- The safety property: when the callback's own error is rethrown, the slot holds the saved
word again. A caller that sees anything but an `AggregateError` can rely on the old state. -/
theorem original_exit_restores (s : Scenario) (h : (run s).1 = .original) : (run s).2 = s.initial := by
  unfold run at h ⊢
  by_cases h1 : s.initialValid = false
  · rw [ite_eq_left h1] at h; simp at h
  · rw [ite_eq_right h1] at h ⊢
    by_cases h2 : (runWrites s.initial s.writes).2.1 = false ∧ s.runFails = false
    · rw [ite_eq_left h2] at h; simp at h
    · rw [ite_eq_right h2] at h ⊢
      by_cases h3 : (runWrites s.initial s.writes).2.2 = false
      · rw [ite_eq_left h3]
        exact runWrites_not_attempted _ _ h3
      · rw [ite_eq_right h3] at h ⊢
        exact restoreExit_original _ _ _ h

/-- An `AggregateError` is raised only after a write was attempted. -/
theorem aggregate_requires_attempt (s : Scenario) (h : (run s).1 = .aggregate) :
    (runWrites s.initial s.writes).2.2 = true := by
  unfold run at h
  by_cases h1 : s.initialValid = false
  · rw [ite_eq_left h1] at h; simp at h
  · rw [ite_eq_right h1] at h
    by_cases h2 : (runWrites s.initial s.writes).2.1 = false ∧ s.runFails = false
    · rw [ite_eq_left h2] at h; simp at h
    · rw [ite_eq_right h2] at h
      by_cases h3 : (runWrites s.initial s.writes).2.2 = false
      · rw [ite_eq_left h3] at h; simp at h
      · simpa using h3

/-- A backend whose restoring write stores the word never causes an `AggregateError`. -/
theorem honest_restore_never_aggregates (s : Scenario) (h : s.restore = .ok) : (run s).1 ≠ .aggregate := by
  unfold run
  by_cases h1 : s.initialValid = false
  · rw [ite_eq_left h1]; simp
  · rw [ite_eq_right h1]
    by_cases h2 : (runWrites s.initial s.writes).2.1 = false ∧ s.runFails = false
    · rw [ite_eq_left h2]; simp
    · rw [ite_eq_right h2]
      by_cases h3 : (runWrites s.initial s.writes).2.2 = false
      · rw [ite_eq_left h3]; simp
      · rw [ite_eq_right h3, h]; simp [restoreExit]

/-- An invalid saved word stops the call before any write. -/
theorem invalid_saved_writes_nothing (s : Scenario) (h : s.initialValid = false) :
    run s = (.invalidSaved, s.initial) := by
  unfold run; rw [ite_eq_left h]

/-- A call that returns ran every write without a throw and the callback did not fail. -/
theorem returned_exit (s : Scenario) (h : (run s).1 = .returned) :
    s.runFails = false ∧ (run s).2 = (runWrites s.initial s.writes).1 := by
  unfold run at h ⊢
  by_cases h1 : s.initialValid = false
  · rw [ite_eq_left h1] at h; simp at h
  · rw [ite_eq_right h1] at h ⊢
    by_cases h2 : (runWrites s.initial s.writes).2.1 = false ∧ s.runFails = false
    · rw [ite_eq_left h2]; exact ⟨h2.2, rfl⟩
    · rw [ite_eq_right h2] at h
      by_cases h3 : (runWrites s.initial s.writes).2.2 = false
      · rw [ite_eq_left h3] at h; simp at h
      · rw [ite_eq_right h3] at h
        cases hr : s.restore <;> rw [hr] at h <;> simp [restoreExit] at h
        split at h <;> simp at h

/-! Non-vacuity: each exit is reachable, including the lying-backend case the read-back catches. -/

theorem witness_returned : run ⟨1, true, [(2, .ok)], false, .ok⟩ = (.returned, 2) := by decide
theorem witness_invalid : run ⟨1, false, [(2, .ok)], true, .ok⟩ = (.invalidSaved, 1) := by decide
theorem witness_original_restored : run ⟨1, true, [(2, .ok)], true, .ok⟩ = (.original, 1) := by decide
theorem witness_original_untouched : run ⟨1, true, [], true, .reject⟩ = (.original, 1) := by decide
theorem witness_aggregate_rejected : run ⟨1, true, [(2, .ok)], true, .reject⟩ = (.aggregate, 2) := by decide
theorem witness_aggregate_dropped : run ⟨1, true, [(2, .ok)], true, .drop⟩ = (.aggregate, 2) := by decide
theorem witness_drop_harmless : run ⟨1, true, [(2, .drop)], true, .drop⟩ = (.original, 1) := by decide

end Rollback

end TransitionSpec
