-- Appended to the unchanged Framing namespace from ../host/HostSpec.lean by
-- framing.test.mjs, isolating it from unrelated newer-version semver lemmas.
open Lean

def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  let json ← IO.ofExcept (Json.parse input)
  let cases ← IO.ofExcept json.getArr?
  for entry in cases do
    let pieces ← IO.ofExcept entry.getArr?
    let mut chunks : List (List Char) := []
    for piece in pieces do
      let text ← IO.ofExcept piece.getStr?
      chunks := chunks ++ [text.toList]
    let result := chunks.foldl HostSpec.Framing.feed ([], [])
    let frames := result.1.map (fun frame => String.ofList frame.text)
    IO.println (Json.mkObj [("frames", toJson frames), ("remaining", toJson (String.ofList result.2))]).compress
