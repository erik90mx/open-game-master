import { RANGES } from '../shared/types.ts';
import type {
  AdversaryDef,
  AdversaryInstance,
  Campaign,
  Character,
  DamageType,
  EventData,
  Message,
  Pending,
  Range,
  Sheet,
  Trait,
} from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { RuleError } from './error.ts';
import type { Rng } from './formula.ts';
import { evalNumber } from './formula.ts';
import type { Vars } from './formula.ts';
import { emptySheetVars, sheetOf } from './sheet.ts';

export type Draft = Omit<Message, 'id' | 'seq' | 'at'>;

export interface Game {
  c: Campaign;
  pcs: Map<string, Character>;
  ix: ContentIndex;
  rng: Rng;
  now: string;
  newId(): string;
  out: Draft[];
}

export interface OpResult {
  guide: string;
  lines: string[];
}

export type LinesResult = string[] & { guide: string; lines: string[] };

export function anyStanding(g: Game): boolean {
  for (const pc of g.pcs.values()) {
    if (pc.status === 'alive') return true;
  }
  return false;
}

export function cleanSentence(text: string): string {
  const trimmed = text.trim().replace(/[.\s]+$/, '');
  return trimmed;
}

export function joinSentences(parts: Array<string | null | undefined | string[]>): string {
  const flat: string[] = [];
  for (const part of parts) {
    if (Array.isArray(part)) flat.push(...part);
    else if (typeof part === 'string') flat.push(part);
  }
  const cleaned = flat
    .map((part) => cleanSentence(part))
    .filter((part) => part.length > 0);
  if (cleaned.length === 0) return '';
  return `${cleaned.join('. ')}.`;
}

export function joinNames(items: readonly string[]): string {
  const list = items.filter((item) => item.length > 0);
  if (list.length === 0) return '';
  if (list.length === 1) return list[0]!;
  if (list.length === 2) return `${list[0]} y ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
}

export function sentence(text: string): string {
  const cleaned = cleanSentence(text);
  if (!cleaned) return '';
  if (/[!?…]$/.test(cleaned)) return cleaned;
  return `${cleaned}.`;
}

export function opResult(lines: string[], guide?: string): OpResult {
  return { guide: guide ?? joinSentences(lines), lines };
}

export function linesResult(lines: string[], guide?: string): LinesResult {
  const result = lines as LinesResult;
  Object.defineProperty(result, 'guide', {
    value: guide ?? joinSentences(lines),
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(result, 'lines', {
    value: lines,
    enumerable: false,
    configurable: true,
  });
  return result;
}

export function emit(g: Game, draft: Draft): void {
  g.out.push(draft);
}

export function event(g: Game, icon: EventData['icon'], lines: string[]): void {
  if (lines.length === 0) return;
  emit(g, {
    kind: 'event',
    userId: null,
    characterId: null,
    text: joinSentences(lines),
    data: { type: 'event', icon, lines: [...lines] },
  });
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function nameKey(text: string): string {
  return normalizeText(text)
    .replace(/n\.º|nº/gu, ' ')
    .replace(/[-_#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchIn<T extends { id: string; name: string }>(
  items: T[],
  text: string,
  label: string,
  validNames: string[],
): T {
  const query = nameKey(text);
  if (!query) throw new RuleError(`Indica ${label}.`);
  const byId = items.find((item) => item.id === text || nameKey(item.id) === query);
  if (byId) return byId;
  const exact = items.filter((item) => nameKey(item.name) === query);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) {
    throw new RuleError(`Hay varios ${label} que coinciden con "${text}". ${validNames.join(', ')}`);
  }
  const prefix = items.filter(
    (item) => nameKey(item.name).startsWith(query) || nameKey(item.id).startsWith(query),
  );
  if (prefix.length === 1) return prefix[0]!;
  const valid = validNames.length > 0 ? ` Válidos: ${validNames.join(', ')}.` : '';
  if (prefix.length > 1) {
    throw new RuleError(`"${text}" es ambiguo entre ${label}s.${valid}`);
  }
  throw new RuleError(`No se encontró ${label} "${text}".${valid}`);
}

export function findPc(g: Game, texto: string): Character {
  const items = [...g.pcs.values()];
  const valid = items.map((pc) => `${pc.name} (${pc.id})`);
  return matchIn(items, texto, 'personaje', valid);
}

export interface ResolveWhoOptions {
  actorId?: string | null;
  exclude?: Iterable<string>;
}

function adversaryAlive(adversary: AdversaryInstance): boolean {
  return !adversary.defeated && adversary.hp > 0;
}

function pickAdversary(
  candidates: AdversaryInstance[],
  options: ResolveWhoOptions = {},
): AdversaryInstance | null {
  if (candidates.length === 0) return null;
  const excluded = new Set(options.exclude ?? []);
  const living = candidates.filter(adversaryAlive);
  if (living.length === 0) return null;
  const eligible = living.filter((adversary) => !excluded.has(adversary.id));
  let pool = eligible.length > 0 ? eligible : living;
  if (options.actorId) {
    const engaged = pool.filter((adversary) => adversary.engaged.includes(options.actorId!));
    if (engaged.length > 0) pool = engaged;
  }
  if (pool.length > 1) {
    const order = new Map<string, number>();
    RANGES.forEach((range, index) => order.set(range, index));
    pool = [...pool].sort(
      (a, b) => (order.get(a.range) ?? 99) - (order.get(b.range) ?? 99),
    );
  }
  return pool[0] ?? null;
}

export function findAdversary(
  g: Game,
  texto: string,
  options: ResolveWhoOptions = {},
): AdversaryInstance {
  const items = g.c.scene.adversaries;
  const query = nameKey(texto);
  if (!query) throw new RuleError('Indica adversario.');
  const excluded = new Set(options.exclude ?? []);
  const byId = items.find((item) => item.id === texto || nameKey(item.id) === query);
  if (byId && !excluded.has(byId.id) && adversaryAlive(byId)) return byId;
  const exact = items.filter((item) => nameKey(item.name) === query);
  const prefix = items.filter(
    (item) => nameKey(item.name).startsWith(query) || nameKey(item.id).startsWith(query),
  );
  const exactLiving = exact.filter(adversaryAlive);
  const prefixLiving = prefix.filter(adversaryAlive);
  const pool = exactLiving.length > 0 ? exactLiving : prefixLiving;
  if (pool.length > 0 && excluded.size > 0 && pool.every((item) => excluded.has(item.id))) {
    const seed = pool[0]!;
    const sameDef = items.filter(
      (item) => adversaryAlive(item) && !excluded.has(item.id) && item.defId === seed.defId,
    );
    const alternative = pickAdversary(sameDef, options);
    if (alternative) return alternative;
  }
  const picked = pickAdversary(pool, options);
  if (picked) return picked;
  const matched = byId ? [byId] : exact.length > 0 ? exact : prefix;
  if (matched.length > 0) {
    throw new RuleError(`${matched[0]!.name} ya está derrotado.`);
  }
  const valid = items.map((adversary) => `${adversary.name} (${adversary.id})`);
  const suffix = valid.length > 0 ? ` Válidos: ${valid.join(', ')}.` : '';
  throw new RuleError(`No se encontró adversario "${texto}".${suffix}`);
}

export function sheet(g: Game, id: string): Sheet {
  const direct = g.pcs.get(id);
  const pc = direct ?? findPc(g, id);
  return sheetOf(pc, g.ix);
}

export function push(g: Game, pending: Pending | Pending[]): void {
  if (!g.c.turn.queue) g.c.turn.queue = [];
  const list = Array.isArray(pending) ? pending : [pending];
  for (const item of list) {
    if (g.c.turn.pending === null) g.c.turn.pending = item;
    else g.c.turn.queue.push(item);
  }
}

export function pendingOwnerCanResolve(g: Game, pending: Pending): boolean {
  if (pending.type === 'rest') return true;
  if (!('characterId' in pending)) return true;
  const pc = g.pcs.get(pending.characterId);
  if (!pc) return false;
  if (pending.type === 'death') return pc.status === 'down';
  return pc.status === 'alive';
}

export function pruneInvalidPending(g: Game): Pending[] {
  const all: Pending[] = [];
  if (g.c.turn.pending !== null) all.push(g.c.turn.pending);
  all.push(...g.c.turn.queue);
  const removed: Pending[] = [];
  const valid: Pending[] = [];
  for (const pending of all) {
    if (pendingOwnerCanResolve(g, pending)) valid.push(pending);
    else removed.push(pending);
  }
  if (removed.length > 0) {
    g.c.turn.pending = valid.shift() ?? null;
    g.c.turn.queue = valid;
  }
  return removed;
}

export function next(g: Game): Pending | null {
  while (g.c.turn.pending !== null && !pendingOwnerCanResolve(g, g.c.turn.pending)) {
    g.c.turn.pending = g.c.turn.queue.shift() ?? null;
  }
  if (g.c.turn.pending === null) {
    while (g.c.turn.queue.length > 0) {
      const candidate = g.c.turn.queue.shift() ?? null;
      if (candidate !== null && pendingOwnerCanResolve(g, candidate)) {
        g.c.turn.pending = candidate;
        break;
      }
    }
  }
  return g.c.turn.pending;
}

export function removePending(g: Game, pending: Pending): void {
  if (g.c.turn.pending === pending) {
    g.c.turn.pending = null;
    next(g);
    return;
  }
  const index = g.c.turn.queue.indexOf(pending);
  if (index >= 0) g.c.turn.queue.splice(index, 1);
}

export function isCharacter(who: Character | AdversaryInstance): who is Character {
  return 'classId' in who;
}

export function resolveWho(
  g: Game,
  who: string | Character | AdversaryInstance,
  options: ResolveWhoOptions = {},
): Character | AdversaryInstance {
  if (typeof who !== 'string') return who;
  const directPc = g.pcs.get(who);
  if (directPc) return directPc;
  try {
    return findPc(g, who);
  } catch {
    try {
      return findAdversary(g, who, options);
    } catch (error) {
      if (error instanceof RuleError && /ya está derrotado/.test(error.message)) throw error;
      const pcs = [...g.pcs.values()].map((pc) => pc.name).join(', ');
      const adversaries = g.c.scene.adversaries.map((adversary) => adversary.name).join(', ');
      throw new RuleError(`No se encontró "${who}". Personajes: ${pcs || 'ninguno'}. Adversarios: ${adversaries || 'ninguno'}.`);
    }
  }
}

export function resolveWhoList(
  g: Game,
  refs: string[],
  options: { actorId?: string | null; distinct?: boolean } = {},
): (Character | AdversaryInstance)[] {
  const used = new Set<string>();
  return refs.map((ref) => {
    const resolved = resolveWho(g, ref, {
      actorId: options.actorId,
      ...(options.distinct ? { exclude: used } : {}),
    });
    if (options.distinct) used.add(resolved.id);
    return resolved;
  });
}

export function whoName(who: Character | AdversaryInstance): string {
  return who.name;
}


const TRAIT_NAMES: Record<Trait, string> = {
  agility: 'Agilidad',
  strength: 'Fuerza',
  finesse: 'Destreza',
  instinct: 'Instinto',
  presence: 'Presencia',
  knowledge: 'Conocimiento',
};

// idiomas: textos
const RANGE_NAMES: Record<Range, string> = {
  melee: 'cuerpo a cuerpo',
  veryClose: 'muy cerca',
  close: 'cerca',
  far: 'lejos',
  veryFar: 'muy lejos',
};

export function traitName(trait: Trait): string {
  return TRAIT_NAMES[trait] ?? trait;
}

export function rangeName(range: Range | string): string {
  if (range in RANGE_NAMES) return RANGE_NAMES[range as Range];
  const key = normalizeText(range).replace(/\s+/g, '');
  const aliases: Record<string, string> = {
    melee: 'cuerpo a cuerpo',
    cuerpoacuerpo: 'cuerpo a cuerpo',
    veryclose: 'muy cerca',
    muycerca: 'muy cerca',
    close: 'cerca',
    cerca: 'cerca',
    far: 'lejos',
    lejos: 'lejos',
    veryfar: 'muy lejos',
    muylejos: 'muy lejos',
  };
  return aliases[key] ?? range;
}

// idiomas: textos
export function damageTypeName(type: DamageType): string {
  return type === 'physical' ? 'físico' : type === 'magical' ? 'mágico' : type;
}

export function damageTypeNames(types: readonly DamageType[]): string {
  const unique = [...new Set(types)];
  return unique.map(damageTypeName).join(' y ');
}

export function severityName(severity: number): string {
  if (severity >= 3) return 'Grave';
  if (severity === 2) return 'Mayor';
  return 'Menor';
}

function applyChangeNumber(current: number, op: string, value: number): number {
  if (op === 'add') return current + value;
  if (op === 'subtract') return current - value;
  if (op === 'override') return value;
  if (op === 'multiply') return current * value;
  if (op === 'upgrade') return Math.max(current, value);
  if (op === 'downgrade') return Math.min(current, value);
  return current;
}

function effectCompare(condition: { left: string; op: string; right: string }, vars: Vars): boolean {
  const left = evalNumber(condition.left, vars);
  const right = evalNumber(condition.right, vars);
  if (condition.op === '>=') return left >= right;
  if (condition.op === '>') return left > right;
  if (condition.op === '<=') return left <= right;
  if (condition.op === '<') return left < right;
  return left === right;
}

interface AdversaryEffectSource {
  changes: { key: string; op: string; value: string }[];
  when: { type: string; [key: string]: unknown }[];
  stacks: number;
  vars: Record<string, number>;
}

function adversaryEffectSources(adv: AdversaryInstance, def: AdversaryDef): AdversaryEffectSource[] {
  const sources: AdversaryEffectSource[] = [];
  for (const feature of def.features ?? []) {
    for (const effect of feature.effects ?? []) {
      const implicitAlways = effect.always === undefined && effect.toggle !== true;
      if (effect.always === true || implicitAlways) {
        sources.push({
          changes: effect.changes ?? [],
          when: effect.when ?? [],
          stacks: effect.stacks?.start ?? 1,
          vars: {},
        });
      }
    }
  }
  for (const active of adv.effects ?? []) {
    sources.push({
      changes: active.changes ?? [],
      when: active.when ?? [],
      stacks: active.stacks ?? 1,
      vars: { ...(active.vars ?? {}) },
    });
  }
  return sources;
}

function adversaryVarsForEffects(
  g: Pick<Game, 'c' | 'pcs' | 'ix'>,
  adv: AdversaryInstance,
  def: AdversaryDef,
  source: AdversaryEffectSource,
): Vars {
  return {
    ...emptySheetVars(),
    prof: 1,
    tier: def.tier,
    level: def.tier,
    itemTier: def.tier,
    scale: 1,
    stacks: source.stacks,
    hpMax: adv.hpMax,
    hpMarked: Math.max(0, adv.hpMax - adv.hp),
    stressMax: adv.stressMax,
    stressMarked: Math.max(0, adv.stressMax - adv.stress),
    fear: g.c.fear,
    partySize: g.pcs.size,
    patronDie: 6,
    comboDie: 6,
    ...source.vars,
  };
}

export function adversaryDifficulty(
  g: Pick<Game, 'c' | 'pcs' | 'ix'>,
  adv: AdversaryInstance,
): number {
  const def = g.ix.adversary(adv.defId);
  let difficulty = adv.difficulty;
  if (!def) return difficulty;
  for (const source of adversaryEffectSources(adv, def)) {
    const vars = adversaryVarsForEffects(g, adv, def, source);
    for (const change of source.changes) {
      if (change.key !== 'difficulty') continue;
      let ok = true;
      for (const condition of source.when) {
        if (condition.type !== 'compare') continue;
        if (!effectCompare(condition as unknown as { left: string; op: string; right: string }, vars)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      try {
        const value = evalNumber(change.value, vars);
        difficulty = applyChangeNumber(difficulty, change.op, value);
      } catch {
        // Una fórmula de contenido ajena no rompe la Dificultad.
      }
    }
  }
  return difficulty;
}

export function removePendingForCharacter(
  g: Game,
  characterId: string,
  types: Pending['type'][] = ['roll', 'damage'],
): void {
  const snapshot = [g.c.turn.pending, ...g.c.turn.queue].filter(
    (pending): pending is Pending =>
      pending !== null && types.includes(pending.type) && 'characterId' in pending && pending.characterId === characterId,
  );
  for (const pending of snapshot) removePending(g, pending);
}
