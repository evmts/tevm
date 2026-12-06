import TransitionSpec

/-!
Batch oracle for `TransitionSpec`. Reads one comma-separated query per stdin line and writes
one answer line per query. Numbers are decimal.

```
P,<op>,...                                  -> e<n>.<n>...,...      one field per poll: the emitted blocks
     op = s                    a new subscription
        | p<head>              a poll with every block available
        | p<head>m<block>      a poll where `block` cannot be fetched
R,<object>,<v2>,<id>,<result>,<error>,<errorOk>,<expected>
     id = n<decimal> | z (null) | x (another JSON type)             -> result | rpcError | fault
W,<initial>,<valid>,<runFails>,<restore>,<word>:<fault>,...
     fault, restore = o (ok) | r (reject) | d (drop)                -> <exit>,<final word>
```
-/

open TransitionSpec

def splitOn (sep : Char) : List Char → List (List Char)
  | [] => [[]]
  | c :: cs =>
    match splitOn sep cs with
    | [] => [[]]
    | hd :: tl => if c == sep then [] :: hd :: tl else (c :: hd) :: tl

def parseNat (cs : List Char) : Nat := cs.foldl (fun acc c => acc * 10 + (c.toNat - 48)) 0

def flag (cs : List Char) : Bool := cs == ['1']

def pollAnswer (emitted : List Nat) : String :=
  "e" ++ String.intercalate "." (emitted.map toString)

def runPollOps : Poller.State → List (List Char) → List String → List String
  | _, [], acc => acc.reverse
  | s, op :: rest, acc =>
    match op with
    | 'p' :: body =>
      match splitOn 'm' body with
      | [head] =>
        let r := Poller.poll s (parseNat head) (fun _ => true)
        runPollOps r.1 rest (pollAnswer r.2 :: acc)
      | [head, missing] =>
        let m := parseNat missing
        let r := Poller.poll s (parseNat head) (fun n => n != m)
        runPollOps r.1 rest (pollAnswer r.2 :: acc)
      | _ => runPollOps s rest acc
    | _ => runPollOps (Poller.subscribe s) rest acc

def parseId : List Char → Rpc.RespId
  | 'n' :: digits => .num (parseNat digits)
  | ['z'] => .null
  | _ => .other

def outcomeName : Rpc.Outcome → String
  | .result => "result"
  | .rpcError => "rpcError"
  | .fault => "fault"

def parseFault : List Char → Rollback.Fault
  | ['r'] => .reject
  | ['d'] => .drop
  | _ => .ok

def parseWrite (field : List Char) : Nat × Rollback.Fault :=
  match splitOn ':' field with
  | [word, fault] => (parseNat word, parseFault fault)
  | _ => (0, .ok)

def exitName : Rollback.Exit → String
  | .returned => "returned"
  | .invalidSaved => "invalidSaved"
  | .original => "original"
  | .aggregate => "aggregate"

def answer (line : List Char) : String :=
  match splitOn ',' line with
  | ['P'] :: ops => String.intercalate "," (runPollOps Poller.init ops [])
  | [['R'], o, v, id, hr, he, eo, expected] =>
    outcomeName (Rpc.classify ⟨flag o, flag v, parseId id, flag hr, flag he, flag eo⟩ (parseNat expected))
  | ['W'] :: initial :: valid :: runFails :: restore :: writes =>
    let r := Rollback.run ⟨parseNat initial, flag valid, writes.map parseWrite, flag runFails, parseFault restore⟩
    exitName r.1 ++ "," ++ toString r.2
  | _ => "?"

partial def loop (stdin stdout : IO.FS.Stream) : IO Unit := do
  let line ← stdin.getLine
  if line.isEmpty then return
  let query := line.toList.filter (fun c => c != '\n' && c != '\r')
  stdout.putStrLn (answer query)
  loop stdin stdout

def main : IO Unit := do
  let stdin ← IO.getStdin
  let stdout ← IO.getStdout
  loop stdin stdout
  stdout.flush
