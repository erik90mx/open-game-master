import type { DamageRoll, DamageType, DefenseOption, Formula } from '../shared/types.ts';
import { maxDice, rollFormula } from './formula.ts';
import type { Rng, Vars } from './formula.ts';

export interface DefenseStats {
  resist?: Partial<Record<DamageType, 'none' | 'resist' | 'immune'>>;
  reduce?: Partial<Record<DamageType, number>>;
}

export interface DefenseSheet {
  armorMax?: number;
  armorSteps?: number;
  armorPerHit?: number;
  armorBlocked?: readonly DamageType[];
  stressMax?: number;
  stressReduce?: Partial<Record<'minor' | 'major' | 'severe' | 'any', number | null>>;
}

export interface DefenseOptionsInput {
  severity: number;
  types: readonly DamageType[];
  direct: boolean;
  sheet: DefenseSheet;
  marks: { armor: number; stress: number };
}

export function severityOf(amount: number, major: number | null, severe: number | null): 0 | 1 | 2 | 3 {
  if (amount <= 0) return 0;
  if (major === null || severe === null) return 1;
  if (amount >= severe) return 3;
  if (amount >= major) return 2;
  return 1;
}

export function reduceDamage(
  amount: number,
  types: readonly DamageType[],
  stats: DefenseStats,
): number {
  if (amount <= 0) return 0;
  const seen = [...new Set(types)];
  const resist = stats.resist ?? {};
  const reduce = stats.reduce ?? {};
  let remaining = amount;

  if (seen.length > 0 && seen.every((type) => (resist[type] ?? 'none') === 'immune')) {
    return 0;
  }
  if (
    seen.length > 0 &&
    seen.every((type) => {
      const value = resist[type] ?? 'none';
      return value === 'resist' || value === 'immune';
    })
  ) {
    remaining = Math.ceil(remaining / 2);
  }

  if (seen.length > 0) {
    const values = seen.map((type) => Math.max(0, reduce[type] ?? 0));
    if (values.every((value) => value > 0)) {
      remaining = Math.max(0, remaining - Math.min(...values));
    }
  }
  return Math.max(0, remaining);
}

export function rollDamage(
  formula: Formula,
  vars: Vars,
  options: { crit: boolean; types: readonly DamageType[] },
  rng: Rng,
): DamageRoll {
  const rolled = rollFormula(formula, vars, rng);
  const critBonus = options.crit ? maxDice(formula, vars) : 0;
  return {
    text: rolled.text,
    dice: rolled.dice,
    flat: rolled.flat,
    critBonus,
    total: rolled.total + critBonus,
    types: [...options.types],
  };
}

export function defenseOptions(input: DefenseOptionsInput): DefenseOption[] {
  const { severity, types, direct, sheet, marks } = input;
  if (severity <= 0) return [];
  const options: DefenseOption[] = [];

  const armorMax = sheet.armorMax ?? 0;
  const armorLeft = armorMax - (marks.armor ?? 0);
  const blocked = sheet.armorBlocked ?? [];
  const allBlocked = types.length > 0 && types.every((type) => blocked.includes(type));
  if (!direct && armorLeft > 0 && !allBlocked) {
    const perHitRaw = sheet.armorPerHit ?? 1;
    const perHit = perHitRaw > 0 ? Math.trunc(perHitRaw) : 1;
    const max = Math.min(armorLeft, perHit);
    const stepsRaw = sheet.armorSteps ?? 1;
    const steps = stepsRaw > 0 ? stepsRaw : 1;
    if (max > 0) {
      options.push({
        id: 'armor',
        label: 'Armadura',
        cost: { res: 'armor', amount: 1 },
        steps,
        max,
      });
    }
  }

  const stressReduce = sheet.stressReduce ?? {};
  const specific = severity >= 3 ? stressReduce.severe : severity === 2 ? stressReduce.major : stressReduce.minor;
  const costs = [specific, stressReduce.any].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  );
  if (costs.length > 0) {
    const amount = Math.min(...costs);
    const stressLeft = sheet.stressMax === undefined ? Infinity : sheet.stressMax - (marks.stress ?? 0);
    if (stressLeft >= amount) {
      options.push({
        id: 'stress',
        label: 'Estrés',
        cost: { res: 'stress', amount },
        steps: 1,
        max: 1,
      });
    }
  }

  return options;
}

export function applyDefense(
  severity: number,
  chosen: readonly { steps: number }[],
  severityDown: number,
): 0 | 1 | 2 | 3 {
  const chosenSteps = chosen.reduce((sum, option) => sum + Math.max(0, option.steps ?? 0), 0);
  const free = Math.max(0, severityDown ?? 0);
  const result = Math.max(0, Math.min(3, Math.trunc(severity - chosenSteps - free)));
  return result as 0 | 1 | 2 | 3;
}
