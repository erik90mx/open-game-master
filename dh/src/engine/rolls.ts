import type { DualityOutcome, Part, RollKind } from '../shared/types.ts';
import { RuleError } from './error.ts';
import type { Rng } from './formula.ts';

export { fixedRng, webRng } from './formula.ts';

export interface ExtraRoll {
  kind: 'advantage' | 'disadvantage';
  sides: number;
  value: number;
  used: boolean;
}

export interface DualityInput {
  mods: Part[];
  adv?: number;
  dis?: number;
  helpDice?: number[];
  difficulty: number | null;
  hopeDie?: number;
  fearDie?: number;
  kind?: RollKind;
  forceCrit?: boolean;
}

export interface DualityResult {
  hope: number;
  fear: number;
  extra: { kind: 'advantage' | 'disadvantage'; value: number } | null;
  extraRolls: ExtraRoll[];
  parts: Part[];
  total: number;
  success: boolean | null;
  outcome: DualityOutcome | null;
}

export interface SettledDualityResult extends DualityResult {
  success: boolean;
  outcome: DualityOutcome;
}

interface DualityMeta {
  kind: RollKind;
  forceCrit: boolean;
  crit: boolean;
}

const META: unique symbol = Symbol('dualityMeta');
type InternalResult = DualityResult & { [META]?: DualityMeta };

function rollDie(rng: Rng, sides: number): number {
  if (!Number.isInteger(sides) || sides < 1) throw new RuleError('Un dado debe tener al menos una cara');
  return rng.die(sides);
}

function withMeta<T extends DualityResult>(result: T, meta: DualityMeta): T {
  Object.defineProperty(result, META, { value: meta, enumerable: false });
  return result;
}

function decideOutcome(
  kind: RollKind,
  crit: boolean,
  hope: number,
  fear: number,
  total: number,
  difficulty: number | null,
): { success: boolean | null; outcome: DualityOutcome | null } {
  if (kind === 'reaction') {
    if (crit) return { success: true, outcome: 'crit' };
    if (difficulty === null) return { success: null, outcome: null };
    const success = total >= difficulty;
    return { success, outcome: success ? 'success' : 'fail' };
  }
  if (crit) return { success: true, outcome: 'crit' };
  if (difficulty === null) return { success: null, outcome: null };
  const success = total >= difficulty;
  if (success) return { success: true, outcome: hope > fear ? 'successHope' : 'successFear' };
  return { success: false, outcome: hope > fear ? 'failHope' : 'failFear' };
}

export function rollDuality(input: DualityInput, rng: Rng): DualityResult {
  const kind = input.kind ?? 'action';
  const hopeDie = input.hopeDie ?? 12;
  const fearDie = input.fearDie ?? 12;
  const hope = rollDie(rng, hopeDie);
  const fear = rollDie(rng, fearDie);

  let ownAdv = Math.max(0, Math.trunc(input.adv ?? 0));
  let disLeft = Math.max(0, Math.trunc(input.dis ?? 0));
  const help = kind === 'reaction' ? [] : [...(input.helpDice ?? [])];

  // La ayuda se conserva frente a la ventaja propia al cancelar desventajas.
  const cancelOwn = Math.min(ownAdv, disLeft);
  ownAdv -= cancelOwn;
  disLeft -= cancelOwn;
  while (disLeft > 0 && help.length > 0) {
    help.pop();
    disLeft -= 1;
  }

  const extraRolls: ExtraRoll[] = [];
  let extra: DualityResult['extra'] = null;

  if (disLeft > 0) {
    const value = rollDie(rng, 6);
    extraRolls.push({ kind: 'disadvantage', sides: 6, value, used: true });
    extra = { kind: 'disadvantage', value };
  } else if (ownAdv > 0 || help.length > 0) {
    const advantageRolls: ExtraRoll[] = [];
    if (ownAdv > 0) {
      const value = rollDie(rng, 6);
      advantageRolls.push({ kind: 'advantage', sides: 6, value, used: false });
    }
    for (const sides of help) {
      const value = rollDie(rng, sides);
      advantageRolls.push({ kind: 'advantage', sides, value, used: false });
    }
    let best: ExtraRoll | undefined;
    for (const roll of advantageRolls) {
      // En empate gana la ayuda, que va después de la ventaja propia.
      if (!best || roll.value >= best.value) best = roll;
    }
    if (best) best.used = true;
    extraRolls.push(...advantageRolls);
    extra = { kind: 'advantage', value: best!.value };
  }

  const parts: Part[] = [
    { label: 'Esperanza', value: hope },
    { label: 'Miedo', value: fear },
    ...(input.mods ?? []).map((part) => ({ label: part.label, value: part.value })),
  ];
  if (extra) {
    parts.push({
      label: extra.kind === 'advantage' ? 'Ventaja' : 'Desventaja',
      value: extra.kind === 'advantage' ? extra.value : -extra.value,
    });
  }
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const crit = input.forceCrit === true || hope === fear;
  const { success, outcome } = decideOutcome(kind, crit, hope, fear, total, input.difficulty);

  return withMeta(
    { hope, fear, extra, extraRolls, parts, total, success, outcome },
    { kind, forceCrit: input.forceCrit === true, crit },
  );
}

export function settle(roll: DualityResult, difficulty: number): SettledDualityResult;
export function settle(roll: DualityResult, difficulty: null): DualityResult;
export function settle(roll: DualityResult, difficulty: number | null): DualityResult;
export function settle(roll: DualityResult, difficulty: number | null): DualityResult {
  if (difficulty === null) return roll;
  const meta = (roll as InternalResult)[META];
  const kind = meta?.kind ?? (roll.outcome === 'success' || roll.outcome === 'fail' ? 'reaction' : 'action');
  const crit = meta?.crit === true || meta?.forceCrit === true || roll.hope === roll.fear || roll.outcome === 'crit';
  const { success, outcome } = decideOutcome(kind, crit, roll.hope, roll.fear, roll.total, difficulty);
  return withMeta(
    { ...roll, success, outcome },
    { kind, forceCrit: meta?.forceCrit === true, crit },
  );
}

export interface GmInput {
  bonus: number;
  adv?: number;
  evasion: number;
}

export interface GmResult {
  dice: number[];
  d20: number;
  total: number;
  hit: boolean;
  crit: boolean;
}

export function rollGm(input: GmInput, rng: Rng): GmResult {
  const adv = input.adv ?? 0;
  const dice: number[] = [];
  if (adv > 0 || adv < 0) {
    dice.push(rollDie(rng, 20), rollDie(rng, 20));
  } else {
    dice.push(rollDie(rng, 20));
  }
  const d20 = adv > 0 ? Math.max(...dice) : adv < 0 ? Math.min(...dice) : dice[0]!;
  const total = d20 + input.bonus;
  const crit = d20 === 20;
  const hit = crit || total >= input.evasion;
  return { dice, d20, total, hit, crit };
}

export function spotlightAfter(outcome: DualityOutcome | null): 'players' | 'gm' {
  switch (outcome) {
    case 'crit':
    case 'successHope':
    case 'success':
      return 'players';
    default:
      return 'gm';
  }
}

// idiomas: textos
export function outcomeName(outcome: DualityOutcome | null): string {
  switch (outcome) {
    case 'crit':
      return 'crítico';
    case 'successHope':
      return 'éxito con Esperanza';
    case 'successFear':
      return 'éxito con Miedo';
    case 'failHope':
      return 'fallo con Esperanza';
    case 'failFear':
      return 'fallo con Miedo';
    case 'success':
      return 'éxito';
    case 'fail':
      return 'fallo';
    default:
      return 'sin resultado';
  }
}
