import type {
  AdversaryInstance,
  Character,
  ConditionId,
  Feature,
  ResourceDef,
} from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { RuleError } from './error.ts';
import { evalNumber } from './formula.ts';
import type { Vars } from './formula.ts';
import {
  isCharacter,
  linesResult,
  push,
  removePending,
  removePendingForCharacter,
  resolveWho,
} from './game.ts';
import type { Game, LinesResult } from './game.ts';
import { sheetOf, varsOf } from './sheet.ts';

type ResourceAlias =
  | 'hp'
  | 'stress'
  | 'armor'
  | 'hope'
  | 'fear'
  | 'pv'
  | 'estres'
  | 'armadura'
  | 'esperanza'
  | 'miedo'
  | 'salud'
  | string;

function normalizeResource(res: ResourceAlias): string {
  const value = String(res).toLowerCase();
  if (value === 'hp' || value === 'pv' || value === 'salud' || value === 'health' || value === 'hitpoints') {
    return 'hp';
  }
  if (value === 'stress' || value === 'estres') return 'stress';
  if (value === 'armor' || value === 'armadura' || value === 'armour') return 'armor';
  if (value === 'hope' || value === 'esperanza') return 'hope';
  if (value === 'fear' || value === 'miedo') return 'fear';
  return value;
}

function isResourceDef(value: unknown): value is ResourceDef {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'kind' in value &&
      'refill' in value &&
      (value as { kind?: unknown }).kind === 'tokens',
  );
}

function findFeatureInPack(value: unknown, featureId: string): { feature: Feature; resource?: ResourceDef } | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findFeatureInPack(entry, featureId);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const object = value as Record<string, unknown>;
  if (
    object.id === featureId &&
    (Array.isArray(object.actions) || Array.isArray(object.effects) || typeof object.form === 'string')
  ) {
    return {
      feature: object as unknown as Feature,
      resource: isResourceDef(object.resource) ? (object.resource as ResourceDef) : undefined,
    };
  }
  for (const entry of Object.values(object)) {
    const found = findFeatureInPack(entry, featureId);
    if (found) return found;
  }
  return null;
}

function resourceEntry(
  featureId: string,
  ix?: ContentIndex,
  explicit?: ResourceDef | null,
): { resource: ResourceDef | null; name: string } {
  let resource = explicit ?? null;
  let name = '';
  if (ix) {
    const foundFeature = findFeatureInPack(ix.pack, featureId);
    if (foundFeature) {
      name = foundFeature.feature.name;
      if (!resource && foundFeature.resource) resource = foundFeature.resource;
    }
    if (!name) {
      const card = ix.card(featureId);
      if (card) {
        name = card.name;
        if (!resource && card.feature.resource) resource = card.feature.resource;
      }
    }
  }
  return { resource, name };
}

// idiomas: textos
export function tokenNameOf(ix: ContentIndex | undefined, featureId: string, fallback = 'fichas'): string {
  if (!ix) return fallback;
  const found = findFeatureInPack(ix.pack, featureId);
  if (found?.feature.name) return found.feature.name;
  const card = ix.card(featureId);
  if (card?.name) return card.name;
  return fallback;
}

function evalTokenFormula(formula: string | undefined, vars: Vars | undefined): number | null {
  if (formula === undefined || formula === null || formula === '') return null;
  if (!vars) {
    const plain = Number(formula);
    return Number.isFinite(plain) ? Math.trunc(plain) : null;
  }
  try {
    return Math.max(0, Math.trunc(evalNumber(formula, vars)));
  } catch {
    return null;
  }
}

export function tokenMaxOf(
  ch: Character,
  featureId: string,
  ixOrResource?: ContentIndex | ResourceDef | { ix?: ContentIndex; resource?: ResourceDef | null; vars?: Vars } | null,
  maybeResourceOrVars?: ResourceDef | Vars | null,
): number | null {
  let ix: ContentIndex | undefined;
  let explicit: ResourceDef | null = null;
  let vars: Vars | undefined;
  for (const arg of [ixOrResource, maybeResourceOrVars]) {
    if (!arg || typeof arg !== 'object') continue;
    if (isResourceDef(arg)) {
      if (!explicit) explicit = arg;
      continue;
    }
    if ('resource' in arg && isResourceDef((arg as { resource?: unknown }).resource)) {
      explicit = (arg as { resource: ResourceDef }).resource;
    }
    if ('pack' in arg && typeof (arg as { pack?: unknown }).pack === 'object') {
      ix = arg as ContentIndex;
      continue;
    }
    if ('ix' in arg && (arg as { ix?: ContentIndex }).ix) {
      ix = (arg as { ix?: ContentIndex }).ix;
      if ('resource' in arg && isResourceDef((arg as { resource?: unknown }).resource)) {
        explicit = (arg as { resource: ResourceDef }).resource;
      }
      if ('vars' in arg && (arg as { vars?: Vars }).vars) vars = (arg as { vars: Vars }).vars;
      continue;
    }
    if ('comboDie' in arg && 'prof' in arg) vars = arg as Vars;
  }
  const { resource } = resourceEntry(featureId, ix, explicit);
  if (!resource || resource.max === null || resource.max === undefined) return null;
  if (!vars && ix) {
    try {
      const sheet = sheetOf(ch, ix);
      vars = varsOf(ch, sheet);
    } catch {
      vars = undefined;
    }
  }
  return evalTokenFormula(resource.max, vars);
}

export function tokensOf(
  ch: Character,
  featureId: string,
  ixOrResource?:
    | ContentIndex
    | ResourceDef
    | { ix?: ContentIndex; resource?: ResourceDef | null; vars?: Vars }
    | null,
  maybeResourceOrVars?: ResourceDef | Vars | null,
  maybeResource?: ResourceDef | Vars | null,
): number {
  let ix: ContentIndex | undefined;
  let explicit: ResourceDef | null = null;
  let vars: Vars | undefined;
  for (const arg of [ixOrResource, maybeResourceOrVars, maybeResource]) {
    if (!arg || typeof arg !== 'object') continue;
    if (isResourceDef(arg)) {
      if (!explicit) explicit = arg;
      continue;
    }
    if ('resource' in arg && isResourceDef((arg as { resource?: unknown }).resource)) {
      explicit = (arg as { resource: ResourceDef }).resource;
    }
    if ('pack' in arg && typeof (arg as { pack?: unknown }).pack === 'object') {
      ix = arg as ContentIndex;
      continue;
    }
    if ('ix' in arg && (arg as { ix?: ContentIndex }).ix) {
      ix = (arg as { ix?: ContentIndex }).ix;
      if ('resource' in arg && isResourceDef((arg as { resource?: unknown }).resource)) {
        explicit = (arg as { resource: ResourceDef }).resource;
      }
      if ('vars' in arg && (arg as { vars?: Vars }).vars) vars = (arg as { vars: Vars }).vars;
      continue;
    }
    if ('comboDie' in arg && 'prof' in arg) vars = arg as Vars;
  }
  const { resource } = resourceEntry(featureId, ix, explicit);
  const hasStored = Boolean(ch.tokens && Object.prototype.hasOwnProperty.call(ch.tokens, featureId));
  const max = resource
    ? resource.max === null || resource.max === undefined
      ? null
      : (() => {
          if (!vars && ix) {
            try {
              vars = varsOf(ch, sheetOf(ch, ix));
            } catch {
              vars = undefined;
            }
          }
          return evalTokenFormula(resource.max, vars);
        })()
    : null;
  if (hasStored) {
    const stored = Math.max(0, Math.trunc(Number(ch.tokens[featureId] ?? 0)));
    return max !== null ? Math.min(stored, max) : stored;
  }
  if (!resource) return 0;
  if (!vars && ix && resource.start !== undefined && resource.start !== null) {
    try {
      vars = varsOf(ch, sheetOf(ch, ix));
    } catch {
      vars = undefined;
    }
  }
  const start = evalTokenFormula(resource.start, vars);
  if (start !== null) return max !== null ? Math.min(start, max) : start;
  if (resource.refill === 'full') return max ?? 0;
  return 0;
}

function tokenValue(
  g: Game,
  who: Character | AdversaryInstance,
  featureId: string,
  feature?: Feature | null,
): number {
  if (isCharacter(who)) return tokensOf(who, featureId, g.ix);
  const stored = who.tokens?.[featureId];
  if (stored !== undefined) return Math.max(0, Math.trunc(stored));
  const def = g.ix.adversary(who.defId);
  const found = def?.features?.find((entry) => entry.id === featureId || entry.name === feature?.name);
  const resource = found?.resource;
  if (!resource) return 0;
  if (resource.start !== undefined && resource.start !== null) {
    const evaled = evalTokenFormula(resource.start, undefined);
    if (evaled !== null) return evaled;
  }
  if (resource.refill === 'full') {
    const max = evalTokenFormula(resource.max ?? undefined, undefined);
    return max ?? 0;
  }
  return 0;
}

export function tokenCount(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  featureId: string,
  feature?: Feature | null,
): number {
  return tokenValue(g, resolveWho(g, whoRef), featureId, feature);
}

function tokenLimit(
  g: Game,
  who: Character | AdversaryInstance,
  featureId: string,
  feature?: Feature | null,
): number | null {
  if (isCharacter(who)) return tokenMaxOf(who, featureId, g.ix);
  const def = g.ix.adversary(who.defId);
  const found = def?.features?.find((entry) => entry.id === featureId || entry.name === feature?.name);
  const resource = found?.resource;
  if (!resource || resource.max === null || resource.max === undefined) return null;
  return evalTokenFormula(resource.max, undefined);
}

export function gainTokens(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  featureId: string,
  amount: number,
  options: { full?: boolean; feature?: Feature | null; name?: string } = {},
): LinesResult {
  const who = resolveWho(g, whoRef);
  const n = Math.max(0, Math.trunc(amount));
  const lines: string[] = [];
  const current = options.full ? 0 : tokenValue(g, who, featureId, options.feature);
  const limit = tokenLimit(g, who, featureId, options.feature);
  let after = current + n;
  if (limit !== null) after = Math.min(limit, after);
  after = Math.max(0, after);
  who.tokens[featureId] = after;
  const gained = options.full ? after : after - current;
  if (gained > 0) lines.push(`${who.name} gana ${gained} ficha${gained === 1 ? '' : 's'}`);
  return linesResult(lines);
}

export function spendTokens(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  featureId: string,
  amount: number,
  options: { feature?: Feature | null; name?: string } = {},
): LinesResult {
  const who = resolveWho(g, whoRef);
  const n = Math.max(0, Math.trunc(amount));
  if (n <= 0) return linesResult([]);
  const current = tokenValue(g, who, featureId, options.feature);
  if (current < n) {
    const name = options.name ?? tokenNameOf(g.ix, featureId, options.feature?.name ?? 'fichas');
    throw new RuleError(`No quedan fichas de ${name}`);
  }
  const after = current - n;
  who.tokens[featureId] = after;
  const lines = [`${who.name} gasta ${n} ficha${n === 1 ? '' : 's'}`];
  return linesResult(lines);
}

export function addCondition(
  who: Character | AdversaryInstance,
  id: ConditionId,
  name: string,
  until: string,
  from: string,
  scene = false,
): boolean {
  if (who.conditions.some((condition) => condition.id === id)) return false;
  who.conditions.push({ id, name, until, from, scene });
  return true;
}

export function removeCondition(who: Character | AdversaryInstance, id: ConditionId): boolean {
  const before = who.conditions.length;
  who.conditions = who.conditions.filter((condition) => condition.id !== id);
  return who.conditions.length !== before;
}

function hasPendingDeath(g: Game, characterId: string): boolean {
  const isDeath = (pending: { type: string; characterId?: string } | null | undefined): boolean =>
    pending?.type === 'death' && pending.characterId === characterId;
  return isDeath(g.c.turn.pending) || g.c.turn.queue.some((pending) => isDeath(pending));
}

export function clearStanceToggles(who: Character | AdversaryInstance): void {
  if (!isCharacter(who)) return;
  who.toggles = who.toggles.filter((id) => !id.toLowerCase().startsWith('stance'));
}

function removeStressVulnerable(who: Character | AdversaryInstance): boolean {
  const before = who.conditions.length;
  who.conditions = who.conditions.filter((condition) => {
    if (condition.id !== 'vulnerable') return true;
    const from = condition.from
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return condition.from !== 'Estrés' && from !== 'stress' && !from.includes('estres');
  });
  return before - who.conditions.length > 0;
}

function removePendingDeath(g: Game, characterId: string): void {
  const all = [g.c.turn.pending, ...g.c.turn.queue];
  for (const pending of all) {
    if (pending?.type === 'death' && pending.characterId === characterId) {
      removePending(g, pending);
    }
  }
}

function addVulnerable(who: Character | AdversaryInstance, g: Game): boolean {
  if (isCharacter(who)) {
    const sheet = sheetOf(who, g.ix);
    if (sheet.immuneTo.includes('vulnerable')) return false;
  }
  return addCondition(
    who,
    'vulnerable',
    'Vulnerable',
    'Liberar al menos 1 Estrés',
    'Estrés',
    false,
  );
}

function markCharacterHp(g: Game, pc: Character, n: number, from: string, lines: string[]): void {
  if (n <= 0) return;
  if (n >= 3) clearStanceToggles(pc);
  const sheet = sheetOf(pc, g.ix);
  const max = sheet.hpMax;
  const before = pc.marks.hp;
  const after = Math.min(max, before + n);
  const marked = after - before;
  if (marked > 0) {
    pc.marks.hp = after;
    lines.push(`${pc.name} marca ${marked} PV`);
  }
  if (before < max && after >= max) {
    pc.status = 'down';
    clearStanceToggles(pc);
    removePendingForCharacter(g, pc.id);
    addCondition(
      pc,
      'unconscious',
      'Inconsciente',
      'Recibir 1 PV o completar un descanso largo',
      from || 'Heridas',
      false,
    );
    lines.push(`${pc.name} cae`);
    if (!hasPendingDeath(g, pc.id)) {
      push(g, { type: 'death', id: g.newId(), characterId: pc.id, callId: null });
    }
  }
}

function markAdversaryHp(adversary: AdversaryInstance, n: number, lines: string[]): void {
  if (n <= 0) return;
  if (adversary.defeated) return;
  const before = adversary.hp;
  const after = Math.max(0, before - n);
  const marked = before - after;
  adversary.hp = after;
  if (marked > 0) lines.push(`${adversary.name} marca ${marked} PV`);
  if (after <= 0) {
    adversary.hp = 0;
    adversary.defeated = true;
    adversary.fate = 'dead';
    lines.push(`${adversary.name} cae`);
  }
}

export function clampMarks(
  g: Game,
  pc: Character,
  antes?: { hpMax: number; stressMax: number; armorMax: number },
): void {
  const sheet = sheetOf(pc, g.ix);
  if (!antes || sheet.hpMax < antes.hpMax) {
    pc.marks.hp = Math.max(0, Math.min(pc.marks.hp, sheet.hpMax));
  }
  if (!antes || sheet.stressMax < antes.stressMax) {
    pc.marks.stress = Math.max(0, Math.min(pc.marks.stress, sheet.stressMax));
  }
  if (!antes || sheet.armorMax < antes.armorMax) {
    pc.marks.armor = Math.max(0, Math.min(pc.marks.armor, sheet.armorMax));
  }
}

export function mark(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  res: ResourceAlias,
  n: number,
  from = '',
): LinesResult {
  const who = resolveWho(g, whoRef);
  const resource = normalizeResource(res);
  const amount = Math.max(0, Math.trunc(n));
  const lines: string[] = [];
  if (amount === 0) return linesResult(lines);

  if (isCharacter(who)) {
    const sheet = sheetOf(who, g.ix);
    if (resource === 'hp') {
      markCharacterHp(g, who, amount, from, lines);
    } else if (resource === 'stress') {
      const max = sheet.stressMax;
      const before = who.marks.stress;
      const capacity = Math.max(0, max - before);
      const marked = Math.min(amount, capacity);
      const after = before + marked;
      if (marked > 0) {
        who.marks.stress = after;
        lines.push(`${who.name} marca ${marked} de Estrés`);
      }
      if (before < max && after >= max) {
        if (addVulnerable(who, g)) lines.push(`${who.name} queda Vulnerable`);
      }
      if (marked < amount) {
        markCharacterHp(g, who, 1, from || 'Estrés', lines);
      }
    } else if (resource === 'armor') {
      const before = who.marks.armor;
      const after = Math.min(sheet.armorMax, before + amount);
      const marked = after - before;
      if (marked > 0) {
        who.marks.armor = after;
        lines.push(`${who.name} usa ${marked} de armadura`);
      }
    } else if (resource === 'hope') {
      const before = who.hope;
      const after = Math.max(0, before - amount);
      if (before !== after) {
        who.hope = after;
        lines.push(`${who.name} pierde ${before - after} de Esperanza`);
      }
    } else if (resource === 'fear') {
      return spendFear(g, amount, from);
    }
  } else {
    const adversary = adversaryOf(who);
    if (adversary.defeated && resource !== 'fear') return linesResult(lines);
    if (resource === 'hp') {
      markAdversaryHp(adversary, amount, lines);
    } else if (resource === 'stress') {
      const before = adversary.stress;
      const marked = Math.min(amount, Math.max(0, before));
      const after = before - marked;
      adversary.stress = after;
      if (marked > 0) lines.push(`${adversary.name} marca ${marked} de Estrés`);
      if (before > 0 && after <= 0) {
        if (addVulnerable(adversary, g)) lines.push(`${adversary.name} queda Vulnerable`);
      }
      if (marked < amount) {
        markAdversaryHp(adversary, 1, lines);
      }
    } else if (resource === 'fear') {
      return spendFear(g, amount, from);
    }
  }
  return linesResult(lines);
}

function adversaryOf(who: AdversaryInstance): AdversaryInstance {
  return who;
}

export function clear(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  res: ResourceAlias,
  n: number,
  from = '',
): LinesResult {
  const who = resolveWho(g, whoRef);
  const resource = normalizeResource(res);
  const amount = Math.max(0, Math.trunc(n));
  const lines: string[] = [];
  if (amount === 0) return linesResult(lines);

  if (isCharacter(who)) {
    const sheet = sheetOf(who, g.ix);
    if (resource === 'hp') {
      const before = Math.max(0, Math.min(who.marks.hp, sheet.hpMax));
      const after = Math.max(0, before - amount);
      const cleared = before - after;
      if (cleared > 0) {
        who.marks.hp = after;
        lines.push(`${who.name} recupera ${cleared} PV`);
      }
      if (who.status === 'down' && cleared > 0) {
        who.status = 'alive';
        removeCondition(who, 'unconscious');
        removePendingDeath(g, who.id);
        lines.push(`${who.name} se despierta`);
      }
    } else if (resource === 'stress') {
      const before = Math.max(0, Math.min(who.marks.stress, sheet.stressMax));
      const after = Math.max(0, before - amount);
      const cleared = before - after;
      if (cleared > 0) {
        who.marks.stress = after;
        lines.push(`${who.name} quita ${cleared} de Estrés`);
      }
      if (cleared > 0) {
        if (removeStressVulnerable(who)) lines.push(`${who.name} ya no está Vulnerable`);
      }
    } else if (resource === 'armor') {
      const before = Math.max(0, Math.min(who.marks.armor, sheet.armorMax));
      const after = Math.max(0, before - amount);
      const cleared = before - after;
      if (cleared > 0) {
        who.marks.armor = after;
        lines.push(`${who.name} repara ${cleared} de armadura`);
      }
    } else if (resource === 'hope') {
      const before = who.hope;
      const after = Math.min(sheet.hopeMax, before + amount);
      if (before !== after) {
        who.hope = after;
        lines.push(`${who.name} gana ${after - before} de Esperanza`);
      }
    } else if (resource === 'fear') {
      return gainFear(g, amount, from);
    }
  } else {
    const adversary = adversaryOf(who);
    if (resource === 'hp') {
      const before = adversary.hp;
      const after = Math.min(adversary.hpMax, before + amount);
      const cleared = after - before;
      if (cleared > 0) {
        adversary.hp = after;
        if (adversary.defeated && after > 0) {
          adversary.defeated = false;
          adversary.fate = null;
        }
        lines.push(`${adversary.name} recupera ${cleared} PV`);
      }
    } else if (resource === 'stress') {
      const before = adversary.stress;
      const after = Math.min(adversary.stressMax, before + amount);
      const cleared = after - before;
      if (cleared > 0) {
        adversary.stress = after;
        if (cleared > 0) {
          if (removeStressVulnerable(adversary)) lines.push(`${adversary.name} ya no está Vulnerable`);
        }
        lines.push(`${adversary.name} quita ${cleared} de Estrés`);
      }
    }
  }
  return linesResult(lines);
}

export function gainHope(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  n = 1,
  _from = '',
): LinesResult {
  const who = resolveWho(g, whoRef);
  if (!isCharacter(who)) throw new RuleError('Los adversarios no tienen Esperanza.');
  const amount = Math.max(0, Math.trunc(n));
  const sheet = sheetOf(who, g.ix);
  const before = who.hope;
  const after = Math.min(sheet.hopeMax, before + amount);
  const lines: string[] = [];
  if (after > before) {
    who.hope = after;
    lines.push(`${who.name} gana ${after - before} de Esperanza`);
  }
  return linesResult(lines);
}

export function spendHope(
  g: Game,
  whoRef: string | Character | AdversaryInstance,
  n = 1,
  _from = '',
): LinesResult {
  const who = resolveWho(g, whoRef);
  if (!isCharacter(who)) throw new RuleError('Los adversarios no tienen Esperanza.');
  const amount = Math.max(0, Math.trunc(n));
  if (amount > who.hope) {
    throw new RuleError(`${who.name} no tiene suficiente Esperanza (${who.hope} de ${amount}).`);
  }
  const lines: string[] = [];
  if (amount > 0) {
    who.hope -= amount;
    lines.push(`${who.name} gasta ${amount} de Esperanza`);
  }
  return linesResult(lines);
}

function parseFearArgs(
  second: number | Character | AdversaryInstance | string | undefined,
  third: number | string | undefined,
): number {
  if (typeof second === 'number') return second;
  if (typeof third === 'number') return third;
  return 1;
}

export function gainFear(g: Game, n: number, from?: string): LinesResult;
export function gainFear(
  g: Game,
  who: Character | AdversaryInstance | string,
  n: number,
  from?: string,
): LinesResult;
export function gainFear(
  g: Game,
  second: number | Character | AdversaryInstance | string = 1,
  third?: number | string,
  _fourth?: string,
): LinesResult {
  const amount = Math.max(0, Math.trunc(parseFearArgs(second, third)));
  const before = g.c.fear;
  const after = Math.min(12, before + amount);
  const lines: string[] = [];
  if (after > before) {
    g.c.fear = after;
    lines.push(`El DJ gana ${after - before} de Miedo`);
  }
  return linesResult(lines);
}

export function spendFear(g: Game, n: number, from?: string): LinesResult;
export function spendFear(
  g: Game,
  who: Character | AdversaryInstance | string,
  n: number,
  from?: string,
): LinesResult;
export function spendFear(
  g: Game,
  second: number | Character | AdversaryInstance | string = 1,
  third?: number | string,
  _fourth?: string,
): LinesResult {
  const amount = Math.max(0, Math.trunc(parseFearArgs(second, third)));
  if (amount > g.c.fear) {
    throw new RuleError(`No hay suficiente Miedo (${g.c.fear} de ${amount}).`);
  }
  const lines: string[] = [];
  if (amount > 0) {
    g.c.fear -= amount;
    lines.push(`El DJ gasta ${amount} de Miedo`);
  }
  return linesResult(lines);
}
