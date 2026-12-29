import type {
  AdversaryDef,
  AdversaryInstance,
  Character,
  DamageRoll,
  DamageType,
  DefenseOption,
  EffectChange,
  EffectWhen,
  PendingDamage,
  Sheet,
} from '../shared/types.ts';
import { defenseOptions, applyDefense, reduceDamage, severityOf } from './damage.ts';
import { RuleError } from './error.ts';
import { evalNumber } from './formula.ts';
import type { Vars } from './formula.ts';
import {
  damageTypeNames,
  event,
  findAdversary,
  findPc,
  isCharacter,
  joinSentences,
  linesResult,
  pruneInvalidPending,
  push,
  removePending,
  resolveWho,
  severityName,
} from './game.ts';
import type { Game, LinesResult } from './game.ts';
import { clearStanceToggles, mark, spendHope } from './resources.ts';
import {
  activeEffectEntries,
  bonusesFor,
  conditionsMatchEffect,
  effectVars,
  sheetOf,
  varsOf,
} from './sheet.ts';
import { TRAITS } from '../shared/types.ts';

type DamageLike =
  | number
  | DamageRoll
  | { amount?: number; total?: number; types?: readonly DamageType[]; direct?: boolean; roll?: DamageRoll };

interface ParsedDamage {
  amount: number;
  types: DamageType[];
  direct: boolean;
  roll: DamageRoll | null;
}

function parseDamage(dmg: DamageLike): ParsedDamage {
  if (typeof dmg === 'number') {
    return { amount: Math.max(0, dmg), types: ['physical'], direct: false, roll: null };
  }
  if ('dice' in dmg && 'total' in dmg) {
    return {
      amount: Math.max(0, dmg.total),
      types: [...dmg.types],
      direct: false,
      roll: dmg,
    };
  }
  const object = dmg as { amount?: number; total?: number; types?: readonly DamageType[]; direct?: boolean; roll?: DamageRoll };
  const amount = object.amount ?? object.total ?? object.roll?.total ?? 0;
  const types = object.types ? [...object.types] : object.roll?.types ? [...object.roll.types] : ['physical'];
  return {
    amount: Math.max(0, amount),
    types: types as DamageType[],
    direct: Boolean(object.direct),
    roll: object.roll ?? null,
  };
}

function applyNumeric(current: number, change: EffectChange, value: number): number {
  switch (change.op) {
    case 'add':
      return current + value;
    case 'subtract':
      return current - value;
    case 'override':
      return value;
    case 'multiply':
      return current * value;
    case 'upgrade':
      return Math.max(current, value);
    case 'downgrade':
      return Math.min(current, value);
  }
}

function normalizeTypeList(types: readonly DamageType[]): DamageType[] {
  return [...new Set(types)];
}

function findPcAttacker(g: Game, from: string): Character | undefined {
  if (!from) return undefined;
  const direct = g.pcs.get(from);
  if (direct) return direct;
  try {
    return findPc(g, from);
  } catch {
    return undefined;
  }
}

function findAdversaryAttacker(g: Game, from: string): AdversaryInstance | undefined {
  if (!from) return undefined;
  const direct = g.c.scene.adversaries.find((adversary) => adversary.id === from || adversary.name === from);
  if (direct) return direct;
  try {
    return findAdversary(g, from);
  } catch {
    return undefined;
  }
}

function damageOrigin(g: Game, from: string): string {
  if (!from) return '';
  const pc = g.pcs.get(from);
  if (pc) return pc.name;
  const adversary = g.c.scene.adversaries.find((entry) => entry.id === from);
  if (adversary) return adversary.name;
  return from;
}

function damageSentence(
  g: Game,
  targetName: string,
  amount: number,
  types: readonly DamageType[],
  severity: number,
  from: string,
): string {
  const origin = damageOrigin(g, from).replace(/[.,;:!?…]+$/u, '').trim();
  const prefix = origin && origin.length <= 60 ? `${origin}: ` : '';
  return `${prefix}${amount} de daño ${damageTypeNames(types)} a ${targetName} (${severityName(severity)})`;
}

function pcEffectMultiplier(
  g: Game,
  pc: Character,
  sheet: Sheet,
  key: string,
  context: Parameters<typeof bonusesFor>[3],
): number {
  const base = varsOf(pc, sheet);
  let multiplier = 1;
  for (const entry of activeEffectEntries(pc, g.ix)) {
    const vars = effectVars(base, entry);
    for (const change of entry.changes) {
      if (change.key !== key) continue;
      if (!conditionsMatchEffect(entry, key, context, vars, pc)) continue;
      const value = evalNumber(change.value, vars);
      multiplier = applyNumeric(multiplier, change, value);
    }
  }
  return multiplier;
}

function adversaryVars(g: Game, adversary: AdversaryInstance, def: AdversaryDef, stacks = 1, extra: Vars = {}): Vars {
  return {
    prof: 1,
    tier: def.tier,
    level: def.tier,
    cast: 0,
    scale: 1,
    stacks,
    itemTier: def.tier,
    agility: 0,
    strength: 0,
    finesse: 0,
    instinct: 0,
    presence: 0,
    knowledge: 0,
    hpMax: adversary.hpMax,
    hpMarked: Math.max(0, adversary.hpMax - adversary.hp),
    stressMax: adversary.stressMax,
    stressMarked: Math.max(0, adversary.stressMax - adversary.stress),
    armorMax: 0,
    armorMarked: 0,
    hope: 0,
    fear: g.c.fear,
    partySize: g.pcs.size,
    patronDie: 6,
    comboDie: 6,
    ...extra,
  };
}

function conditionMatchesForAdversary(
  conditions: readonly EffectWhen[],
  key: string,
  types: readonly DamageType[],
  vars: Vars,
): boolean {
  const relevant =
    key.startsWith('roll.')
      ? ['roll', 'weapon', 'duality', 'compare']
      : key.startsWith('damage.') || key === 'proficiency' || key.startsWith('target.') || key === 'anyDamageType'
        ? ['weapon', 'damage', 'roll', 'compare']
        : key === 'armor.perHit' ||
            key === 'armor.steps' ||
            key === 'severity.down' ||
            key.startsWith('reduce.') ||
            key.startsWith('stressReduce.') ||
            key === 'hpTaken.multiply'
          ? ['damage', 'compare']
          : ['compare'];
  for (const condition of conditions) {
    if (!relevant.includes(condition.type)) continue;
    if (condition.type === 'compare') {
      const left = evalNumber(condition.left, vars);
      const right = evalNumber(condition.right, vars);
      const ok =
        condition.op === '>=' ? left >= right :
        condition.op === '>' ? left > right :
        condition.op === '<=' ? left <= right :
        condition.op === '<' ? left < right :
        left === right;
      if (!ok) return false;
    } else if (condition.type === 'damage') {
      if (!types.includes(condition.damage)) return false;
    } else {
      return false;
    }
  }
  return true;
}

interface AdversaryEffectEntry {
  name: string;
  changes: EffectChange[];
  when: EffectWhen[];
  stacks: number;
  vars: Record<string, number>;
}

function adversaryEffectEntries(adversary: AdversaryInstance, def: AdversaryDef): AdversaryEffectEntry[] {
  const entries: AdversaryEffectEntry[] = [];
  for (const feature of def.features ?? []) {
    for (const effect of feature.effects ?? []) {
      const implicitAlways = effect.always === undefined && effect.toggle !== true;
      if (effect.always === true || implicitAlways) {
        entries.push({
          name: effect.name,
          changes: effect.changes ?? [],
          when: effect.when ?? [],
          stacks: effect.stacks?.start ?? 1,
          vars: {},
        });
      }
    }
  }
  for (const active of adversary.effects ?? []) {
    entries.push({
      name: active.name,
      changes: active.changes ?? [],
      when: active.when ?? [],
      stacks: active.stacks ?? 1,
      vars: { ...(active.vars ?? {}) },
    });
  }
  return entries;
}

function adversaryDefenseStats(
  g: Game,
  adversary: AdversaryInstance,
  def: AdversaryDef,
  types: readonly DamageType[],
): { resist: Record<DamageType, 'none' | 'resist' | 'immune'>; reduce: Record<DamageType, number>; hpTaken: number } {
  const resist: Record<DamageType, 'none' | 'resist' | 'immune'> = {
    physical: def.resist?.physical ?? 'none',
    magical: def.resist?.magical ?? 'none',
  };
  const reduce: Record<DamageType, number> = { physical: 0, magical: 0 };
  let hpTaken = 1;
  for (const entry of adversaryEffectEntries(adversary, def)) {
    for (const change of entry.changes) {
      const vars = adversaryVars(g, adversary, def, entry.stacks, entry.vars);
      if (!conditionMatchesForAdversary(entry.when, change.key, types, vars)) continue;
      let value: number;
      try {
        value = evalNumber(change.value, vars);
      } catch {
        continue;
      }
      const key = change.key;
      if (key === 'resist.physical' || key === 'resist.magical') {
        const type: DamageType = key === 'resist.physical' ? 'physical' : 'magical';
        if (change.op === 'subtract' || (change.op === 'override' && value <= 0)) {
          if (resist[type] === 'resist') resist[type] = 'none';
        } else if (resist[type] !== 'immune' && (value > 0 || change.op === 'override')) {
          resist[type] = 'resist';
        }
      } else if (key === 'immune.physical' || key === 'immune.magical') {
        const type: DamageType = key === 'immune.physical' ? 'physical' : 'magical';
        if (change.op === 'subtract' || (change.op === 'override' && value <= 0)) {
          if (resist[type] === 'immune') resist[type] = 'none';
        } else if (value > 0 || change.op === 'override') {
          resist[type] = 'immune';
        }
      } else if (key === 'reduce.physical' || key === 'reduce.magical') {
        const type: DamageType = key === 'reduce.physical' ? 'physical' : 'magical';
        reduce[type] = Math.max(0, applyNumeric(reduce[type], change, value));
      } else if (key === 'hpTaken.multiply') {
        hpTaken = applyNumeric(hpTaken, change, value);
      }
    }
  }
  return { resist, reduce, hpTaken };
}

function attackerModifiers(
  g: Game,
  from: string,
  types: readonly DamageType[],
  weaponIdArg?: string | null,
): { targetMajor: number; targetSevere: number; hpDealt: number; anyType: boolean; attacker?: Character } {
  const pc = findPcAttacker(g, from);
  if (pc) {
    const sheet = sheetOf(pc, g.ix);
    const weaponId = weaponIdArg === undefined ? (pc.equip?.primary ?? null) : weaponIdArg;
    const weapon = weaponId ? g.ix.weapon(weaponId) : undefined;
    const trait = weapon?.trait ?? highestSheetTrait(sheet);
    const context = { kind: 'attack' as const, trait, weaponId, types };
    const bonuses = bonusesFor(sheet, pc, g.ix, context);
    return {
      targetMajor: bonuses.target.major,
      targetSevere: bonuses.target.severe,
      hpDealt: pcEffectMultiplier(g, pc, sheet, 'hpDealt.multiply', context),
      anyType: bonuses.anyType,
      attacker: pc,
    };
  }
  const adversary = findAdversaryAttacker(g, from);
  if (adversary) {
    const def = g.ix.adversary(adversary.defId);
    if (def) {
      let hpDealt = 1;
      for (const entry of adversaryEffectEntries(adversary, def)) {
        for (const change of entry.changes) {
          if (change.key !== 'hpDealt.multiply') continue;
          const vars = adversaryVars(g, adversary, def, entry.stacks, entry.vars);
          if (!conditionMatchesForAdversary(entry.when, change.key, types, vars)) continue;
          try {
            hpDealt = applyNumeric(hpDealt, change, evalNumber(change.value, vars));
          } catch {
            // Una fórmula ajena a la ficha no bloquea el ataque.
          }
        }
      }
      return { targetMajor: 0, targetSevere: 0, hpDealt, anyType: false };
    }
  }
  return { targetMajor: 0, targetSevere: 0, hpDealt: 1, anyType: false };
}

function highestSheetTrait(sheet: Sheet): (typeof TRAITS)[number] {
  let best: (typeof TRAITS)[number] = TRAITS[0];
  let bestValue = sheet.traits[best];
  for (const trait of TRAITS) {
    if (sheet.traits[trait] > bestValue) {
      best = trait;
      bestValue = sheet.traits[trait];
    }
  }
  return best;
}

function adversarySeverityDown(
  g: Game,
  adversary: AdversaryInstance,
  def: AdversaryDef,
  types: readonly DamageType[],
): number {
  let down = 0;
  for (const entry of adversaryEffectEntries(adversary, def)) {
    for (const change of entry.changes) {
      if (change.key !== 'severity.down') continue;
      const vars = adversaryVars(g, adversary, def, entry.stacks, entry.vars);
      if (!conditionMatchesForAdversary(entry.when, change.key, types, vars)) continue;
      try {
        const value = evalNumber(change.value, vars);
        if (change.op === 'add') down += value;
        else if (change.op === 'subtract') down -= value;
        else if (change.op === 'override') down = value;
        else if (change.op === 'multiply') down *= value;
        else if (change.op === 'upgrade') down = Math.max(down, value);
        else if (change.op === 'downgrade') down = Math.min(down, value);
      } catch {
        // Ignora fórmulas que no aplican.
      }
    }
  }
  return Math.max(0, down);
}

export function hitAdversary(
  g: Game,
  idRef: string | AdversaryInstance,
  dmg: DamageLike,
  from = '',
  weaponId?: string | null,
): LinesResult {
  const target = resolveWho(g, idRef, { actorId: findPcAttacker(g, from)?.id ?? null });
  if (isCharacter(target)) throw new RuleError('hitAdversary necesita un adversario.');
  if (target.defeated) throw new RuleError(`${target.name} ya está derrotado.`);
  const def = g.ix.adversary(target.defId);
  if (!def) throw new RuleError(`Falta la definición de ${target.name}.`);
  const parsed = parseDamage(dmg);
  const types = normalizeTypeList(parsed.types);
  const attacker = attackerModifiers(g, from, types, weaponId);
  const defense = adversaryDefenseStats(g, target, def, types);
  const multiplier = attacker.hpDealt * defense.hpTaken;
  let amount = Math.max(0, Math.ceil(parsed.amount * multiplier));
  if (amount > 0) amount = reduceDamage(amount, types, { resist: defense.resist, reduce: defense.reduce });
  const major = def.major === null ? null : def.major + attacker.targetMajor;
  const severe = def.severe === null ? null : def.severe + attacker.targetSevere;
  let severity: number = severityOf(amount, major, severe);
  if (severity > 0) severity = Math.max(0, severity - adversarySeverityDown(g, target, def, types));
  const lines: string[] = [];

  if (severity <= 0) {
    const origin = damageOrigin(g, from);
    return linesResult(lines, `${origin ? `${origin}: ` : ''}${target.name} no recibe daño.`);
  }
  lines.push(damageSentence(g, target.name, amount, types, severity, from));

  const isMinion = def.major === null || def.severe === null || typeof def.minion === 'number';
  if (isMinion) {
    target.hp = 0;
    target.defeated = true;
    target.fate = 'dead';
    lines.push(`${target.name} cae`);
    const step = def.minion && def.minion > 0 ? def.minion : 1;
    const extra = Math.floor(amount / step);
    if (extra > 0) {
      const others = g.c.scene.adversaries.filter((other) => {
        if (other === target || other.defeated) return false;
        const otherDef = g.ix.adversary(other.defId);
        return otherDef?.minion !== undefined || otherDef?.major === null;
      });
      others.sort((a, b) => Number(b.defId === target.defId) - Number(a.defId === target.defId));
      for (const other of others.slice(0, extra)) {
        other.hp = 0;
        other.defeated = true;
        other.fate = 'dead';
        lines.push(`${other.name} cae por el daño en cadena`);
      }
    }
  } else {
    const marked = mark(g, target, 'hp', severity, from);
    lines.push(...marked);
  }

  const guide = joinSentences(lines);
  return linesResult(lines, guide);
}

export function hitCharacter(
  g: Game,
  idRef: string | Character,
  dmg: DamageLike,
  from = '',
  callId: string | null = null,
  direct = false,
): LinesResult {
  const target = resolveWho(g, idRef);
  if (!isCharacter(target)) throw new RuleError('hitCharacter necesita un personaje.');
  if (target.status === 'down') {
    throw new RuleError(`${target.name} está caído; elige otro objetivo.`);
  }
  if (target.status === 'dead' || target.status === 'retired') {
    throw new RuleError(`${target.name} no puede recibir daño.`);
  }
  const parsed = parseDamage(dmg);
  const types = normalizeTypeList(parsed.types);
  const isDirect = direct || parsed.direct;
  const sheet = sheetOf(target, g.ix, { types });
  const attacker = attackerModifiers(g, from, types);
  const base = varsOf(target, sheet);
  let hpTaken = 1;
  const context = { kind: 'attack' as const, trait: highestSheetTrait(sheet), types };
  for (const entry of activeEffectEntries(target, g.ix)) {
    const vars = effectVars(base, entry);
    for (const change of entry.changes) {
      if (change.key !== 'hpTaken.multiply') continue;
      if (!conditionsMatchEffect(entry, change.key, context, vars, target)) continue;
      try {
        hpTaken = applyNumeric(hpTaken, change, evalNumber(change.value, vars));
      } catch {
        // Ignora cambios con fórmulas que no aplican a la ficha.
      }
    }
  }
  let amount = Math.max(0, Math.ceil(parsed.amount * attacker.hpDealt * hpTaken));
  if (amount > 0) amount = reduceDamage(amount, types, { resist: sheet.resist, reduce: sheet.reduce });
  const severity = severityOf(amount, sheet.major, sheet.severe);
  const lines: string[] = [];
  if (severity <= 0) {
    const origin = damageOrigin(g, from);
    return linesResult(lines, `${origin ? `${origin}: ` : ''}${target.name} no recibe daño.`);
  }

  const options = defenseOptions({
    severity,
    types,
    direct: isDirect,
    sheet,
    marks: target.marks,
  });
  if (options.length === 0) {
    if (severity >= 3) clearStanceToggles(target);
    const marked = mark(g, target, 'hp', severity, from);
    lines.push(damageSentence(g, target.name, amount, types, severity, from), ...marked);
    return linesResult(lines, joinSentences(lines));
  }

  const pending: PendingDamage = {
    type: 'damage',
    id: g.newId(),
    characterId: target.id,
    from,
    amount,
    types,
    direct: isDirect,
    hp: severity,
    options,
    callId,
  };
  push(g, pending);
  // idiomas: textos
  const costLabel = (res: 'armor' | 'stress' | 'hope'): string =>
    res === 'armor' ? 'armadura' : res === 'stress' ? 'estrés' : 'Esperanza';
  const optionText = options
    .map((option) => `${option.label} (${costLabel(option.cost.res)} ${option.cost.amount}, -${option.steps})`)
    .join('; ');
  const damageText = damageSentence(g, target.name, amount, types, severity, from);
  lines.push(damageText, `${target.name} debe defenderse (${severityName(severity)})`);
  return linesResult(
    lines,
    `${joinSentences([damageText, `${target.name} debe defenderse`])} Opciones de defensa: ${optionText}.`,
  );
}

function findPendingDamage(g: Game, characterId: string): PendingDamage | undefined {
  const candidates = [
    g.c.turn.pending,
    ...g.c.turn.queue,
  ];
  return candidates.find(
    (pending): pending is PendingDamage =>
      pending?.type === 'damage' && pending.characterId === characterId,
  );
}

export function defend(
  g: Game,
  characterId: string,
  options: Record<string, number>,
): LinesResult {
  const rawId = characterId;
  const removed = pruneInvalidPending(g);
  const removedOwn = removed.some(
    (entry) => entry.type === 'damage' && entry.characterId === rawId,
  );
  let target: Character | AdversaryInstance;
  try {
    target = resolveWho(g, characterId);
  } catch (error) {
    if (removedOwn) {
      const lines = ['Se omite la defensa de quien ya no puede actuar'];
      return linesResult(lines, joinSentences(lines));
    }
    throw error;
  }
  if (!isCharacter(target)) throw new RuleError('Solo los personajes se defienden.');
  if (target.status !== 'alive' && removedOwn) {
    const lines = [`Se omite la defensa de ${target.name}`];
    return linesResult(lines, joinSentences(lines));
  }
  const pending = findPendingDamage(g, target.id);
  if (!pending) throw new RuleError(`${target.name} no tiene un daño pendiente.`);
  const sheet = sheetOf(target, g.ix, { types: pending.types });
  const chosen: { steps: number }[] = [];
  const costs = { armor: 0, stress: 0, hope: 0 };
  const selected: { option: DefenseOption; count: number }[] = [];

  for (const [id, rawCount] of Object.entries(options ?? {})) {
    const count = Math.trunc(rawCount);
    if (!Number.isFinite(count) || count < 0) throw new RuleError('Cantidad de defensa inválida.');
    if (count === 0) continue;
    const option = pending.options.find((candidate) => candidate.id === id);
    if (!option) throw new RuleError(`Opción de defensa desconocida: ${id}.`);
    if (count > option.max) {
      throw new RuleError(`No puedes usar ${option.label} más de ${option.max} veces en este golpe.`);
    }
    selected.push({ option, count });
    for (let index = 0; index < count; index++) chosen.push({ steps: option.steps });
    if (option.cost.res === 'armor') costs.armor += option.cost.amount * count;
    else if (option.cost.res === 'stress') costs.stress += option.cost.amount * count;
    else if (option.cost.res === 'hope') costs.hope += option.cost.amount * count;
  }

  if (sheet.armorMax - target.marks.armor < costs.armor) {
    throw new RuleError(`${target.name} no tiene suficientes ranuras de armadura.`);
  }
  if (sheet.stressMax - target.marks.stress < costs.stress) {
    throw new RuleError(`${target.name} no tiene suficiente Estrés libre para pagar la defensa.`);
  }
  if (target.hope < costs.hope) {
    throw new RuleError(`${target.name} no tiene suficiente Esperanza.`);
  }

  const clauses: string[] = [];
  const addClauses = (produced: string[]): void => {
    for (const line of produced) {
      if (line.startsWith(`${target.name} `)) clauses.push(line.slice(target.name.length + 1));
      else clauses.push(line);
    }
  };
  if (costs.armor > 0) addClauses(mark(g, target, 'armor', costs.armor, 'defensa'));
  if (costs.stress > 0) addClauses(mark(g, target, 'stress', costs.stress, 'defensa'));
  if (costs.hope > 0) addClauses(spendHope(g, target, costs.hope, 'defensa'));

  const finalSeverity = applyDefense(pending.hp, chosen, sheet.severityDown);
  if (finalSeverity > 0) {
    if (finalSeverity >= 3) clearStanceToggles(target);
    addClauses(mark(g, target, 'hp', finalSeverity, pending.from));
  } else {
    clauses.push('evita el daño');
  }
  removePending(g, pending);
  const lines = clauses.length > 0 ? [`${target.name} ${clauses.join(' y ')}`] : [];
  event(g, 'hp', lines);
  const used = selected.map(({ option, count }) => `${option.label} x${count}`).join(', ') || 'sin defensa';
  return linesResult(lines, joinSentences([...lines, `Defensa: ${used}`]));
}

export { adversaryDifficulty } from './game.ts';
