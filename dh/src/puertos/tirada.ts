// Tipos de tiradas que leen DiceOverlay y dice/roll-stage-logic (sin runtime).
export type RollKind = "skill_check" | "saving_throw" | "ability_check" | "attack" | "damage" | "initiative" | "custom";
export type RollVisibility = "public" | "dm" | "blind" | "self" | "secret";
export type RollAttacker =
  | { kind: "sheet" | "enemy" | "pet"; id: string; name: string }
  | { kind: "hazard"; id: null; name: string; hazard: "fall" | "gm" | "trap" | "item" | "effect" | "named" };
export type StoredRoll = {
  id: string;
  kind: RollKind;
  visibility: RollVisibility;
  total: number;
  attacker: RollAttacker | null;
  breakdown: {
    terms: Array<
      | { kind: "dice"; sides: number; dice: Array<{ sides: number; value: number; kept: boolean }> }
      | { kind: "modifier"; sign: 1 | -1; value: number }
    >;
  } | null;
};
