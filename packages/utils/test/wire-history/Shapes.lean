import Lean

namespace Shapes

inductive Leaf where
  | amount | amounts | rawUnion | service | hex | hexList | hexUnion
  deriving DecidableEq, Repr

inductive Field where
  | record | optional | array
  deriving DecidableEq, Repr

inductive Shape where
  | atom (value : Leaf)
  | wrap (kind : Field) (child : Shape)
  deriving DecidableEq, Repr

def wire : Shape → Shape
  | .atom .amount => .atom .hex
  | .atom .amounts => .atom .hexList
  | .atom .rawUnion => .atom .hexUnion
  | .atom other => .atom other
  | .wrap k s => .wrap k (wire s)

def path : Shape → List Field
  | .atom _ => []
  | .wrap k s => k :: path s

def containsRaw : Shape → Bool
  | .atom .amount | .atom .amounts | .atom .rawUnion => true
  | .atom _ => false
  | .wrap _ s => containsRaw s

theorem shape_preserved (s : Shape) : path (wire s) = path s := by
  induction s with
  | atom value => cases value <;> rfl
  | wrap k s ih => simp [wire, path, ih]

theorem data_converted (s : Shape) : containsRaw (wire s) = false := by
  induction s with
  | atom value => cases value <;> rfl
  | wrap k s ih => simp [wire, containsRaw, ih]

theorem service_preserved (fields : List Field) :
    wire (fields.foldr Shape.wrap (.atom .service)) = fields.foldr Shape.wrap (.atom .service) := by
  induction fields with
  | nil => rfl
  | cons k ks ih => simp [wire, ih]

theorem quantities_converted (fields : List Field) :
    wire (fields.foldr Shape.wrap (.atom .amount)) = fields.foldr Shape.wrap (.atom .hex) ∧
    wire (fields.foldr Shape.wrap (.atom .amounts)) = fields.foldr Shape.wrap (.atom .hexList) ∧
    wire (fields.foldr Shape.wrap (.atom .rawUnion)) = fields.foldr Shape.wrap (.atom .hexUnion) := by
  induction fields with
  | nil => exact ⟨rfl, rfl, rfl⟩
  | cons k ks ih => simp [wire, ih.1, ih.2.1, ih.2.2]

def render : Shape → String
  | .atom .amount => "bigint"
  | .atom .amounts => "Set<bigint>"
  | .atom .rawUnion => "bigint | boolean | null"
  | .atom .service => "Service"
  | .atom .hex => "Hex"
  | .atom .hexList => "ReadonlyArray<Hex>"
  | .atom .hexUnion => "Hex | boolean | null"
  | .wrap .record s => "Row<" ++ render s ++ ">"
  | .wrap .optional s => "Maybe<" ++ render s ++ ">"
  | .wrap .array s => "Array<" ++ render s ++ ">"

def layer : Nat → List Shape
  | 0 => [.atom .amount, .atom .amounts, .atom .rawUnion, .atom .service]
  | n+1 => [Field.record, .optional, .array].flatMap fun k => (layer n).map (Shape.wrap k)

-- A fixed seed makes longer paths reproducible without random sampling in proofs.
def seeded : List Shape := Id.run do
  let mut seed : UInt32 := 0x2c7ea212
  let mut out := []
  for i in List.range 128 do
    let mut shape := [Shape.atom .amount, .atom .amounts, .atom .rawUnion, .atom .service][i % 4]?.getD (.atom .amount)
    for _ in List.range (5 + i / 4 % 5) do
      seed := 1664525 * seed + 1013904223
      let field := match seed.toNat % 3 with
        | 0 => Field.record
        | 1 => Field.optional
        | _ => Field.array
      shape := Shape.wrap field shape
    out := shape :: out
  return out

#print axioms shape_preserved
#print axioms data_converted
#print axioms service_preserved
#print axioms quantities_converted

end Shapes

def main : IO Unit := do
  for shape in (List.range 5).flatMap Shapes.layer ++ Shapes.seeded do
    IO.println (Lean.toJson [Shapes.render shape, Shapes.render (Shapes.wire shape)]).compress
