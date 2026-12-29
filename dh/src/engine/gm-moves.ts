import type {
  ActionDef,
  ActiveCondition,
  ActiveEffect,
  AdversaryDef,
  AdversaryInstance,
  Board,
  BoardTheme,
  BondTier,
  ChapterRecord,
  Character,
  DamageRoll,
  DamageType,
  EffectDef,
  EnvironmentDef,
  Feature,
  GmRollData,
  JournalEntry,
  JournalKind,
  NpcBond,
  PendingRoll,
  QuestGoal,
  Range,
  Scene,
  SceneKind,
  Square,
  Threat,
} from '../shared/types.ts';
import { RANGES } from '../shared/types.ts';
import { NOMBRE_TRATO, tratoDe } from '../shared/trato.ts';
import { containsPhrase, namesPattern, textKey, words } from '@/lib/language/text-logic';
import { arrive, ensureRegion, findPlace, putPlace } from './region.ts';
import { advance } from './countdown.ts';
import { rollDamage } from './damage.ts';
import { rateEncounter } from './encounter.ts';
import {
  conditionLabel,
  isShortConditionName,
  normalizeConditionId,
  splitConditionName,
} from './conditions.ts';
import type { ContentIndex } from './content.ts';
import { RuleError } from './error.ts';
import { evalNumber } from './formula.ts';
import type { Vars } from './formula.ts';
import {
  adversaryDifficulty,
  emit,
  event,
  isCharacter,
  joinNames,
  joinSentences,
  normalizeText,
  opResult,
  push,
  rangeName,
  resolveWho,
  resolveWhoList,
  sentence,
} from './game.ts';
import type { Game, OpResult } from './game.ts';
import { hitAdversary, hitCharacter } from './hits.ts';
import {
  addCondition,
  clampMarks,
  clear,
  gainFear,
  gainHope,
  gainTokens,
  mark,
  removeCondition,
  spendFear,
  spendHope,
  spendTokens,
  tokenCount,
  tokenNameOf,
} from './resources.ts';
import { rollGm } from './rolls.ts';
import { covered, freeSquare, gap, rangeOfGap, spotInBand, spotToHit, stepTowards } from './board.ts';
import { gearChange, gearOf } from './gear.ts';
import type { GearRow } from './gear.ts';
import { openBoard, refreshBoard, reinforceBoard, rivalBlockers } from './table-board.ts';
import {
  emptySheetVars,
  sheetOf,
  tierOf,
  varsOf,
} from './sheet.ts';

function norm(value: string): string {
  return normalizeText(value);
}

function parseRange(value: string | undefined, fallback: Range = 'melee'): Range {
  if (!value) return fallback;
  if ((RANGES as readonly string[]).includes(value)) return value as Range;
  const key = norm(value);
  const aliases: Record<string, Range> = {
    'cuerpo a cuerpo': 'melee',
    melee: 'melee',
    'muy cerca': 'veryClose',
    veryclose: 'veryClose',
    'very close': 'veryClose',
    cerca: 'close',
    close: 'close',
    lejos: 'far',
    far: 'far',
    'muy lejos': 'veryFar',
    veryfar: 'veryFar',
    'very far': 'veryFar',
  };
  if (aliases[key]) return aliases[key]!;
  throw new RuleError(`Distancia desconocida: ${value}.`);
}

function parseTypes(value: string | readonly DamageType[] | undefined): DamageType[] {
  if (!value) return ['physical'];
  if (Array.isArray(value)) return [...new Set(value)];
  const key = norm(String(value));
  if (key === 'physical' || key === 'fisico' || key === 'fisica') return ['physical'];
  if (key === 'magical' || key === 'magico' || key === 'magica') return ['magical'];
  if (key === 'both' || key === 'ambos' || key === 'ambas') return ['physical', 'magical'];
  throw new RuleError(`Tipo de daño desconocido: ${value}.`);
}

function stripTrailingParen(query: string): string {
  return query.replace(/\s*\([^()]*\)\s*$/, '').trim();
}

function findNamed<T extends { id: string; name: string; nameEn: string }>(
  all: readonly T[],
  query: string,
  includeIdInPrefix: boolean,
): T | undefined {
  const exactMatch = (value: string): T | undefined => {
    const key = norm(value);
    return (
      all.find((entry) => entry.id === value) ??
      all.find((entry) => norm(entry.name) === key || norm(entry.nameEn) === key)
    );
  };
  const direct = exactMatch(query);
  if (direct) return direct;
  const cleaned = stripTrailingParen(query);
  if (cleaned && cleaned !== query) {
    const exact = exactMatch(cleaned);
    if (exact) return exact;
  }
  const key = norm(cleaned || query);
  const prefix = all.filter(
    (entry) =>
      norm(entry.name).startsWith(key) ||
      norm(entry.nameEn).startsWith(key) ||
      (includeIdInPrefix && norm(entry.id).startsWith(key)),
  );
  return prefix.length === 1 ? prefix[0] : undefined;
}

function findAdversaryDef(g: Game, query: string): AdversaryDef {
  const all = g.ix.pack.adversaries ?? [];
  const found = findNamed(all, query, true);
  if (found) return found;
  const names = all.map((entry) => entry.name).slice(0, 20).join(', ');
  throw new RuleError(`No se encontró el adversario "${query}". Válidos: ${names}.`);
}

function findEnvironment(g: Game, query: string): EnvironmentDef {
  const found = findNamed(g.ix.pack.environments ?? [], query, false);
  if (found) return found;
  throw new RuleError(`No se encontró el entorno "${query}".`);
}

function relentlessCount(def: AdversaryDef): number {
  for (const feature of def.features ?? []) {
    const text = `${feature.id} ${feature.name} ${feature.nameEn} ${feature.text}`;
    if (/relentless|implacable/i.test(text)) {
      const match = text.match(/(?:relentless|implacable)[^0-9]*(\d+)/i);
      if (match) return Math.max(1, Number(match[1]));
      return 1;
    }
  }
  return 1;
}

function adversaryVars(g: Game, adv: AdversaryInstance, def: AdversaryDef, extra: Partial<Vars> = {}): Vars {
  return {
    ...emptySheetVars(),
    prof: 1,
    tier: def.tier,
    level: def.tier,
    itemTier: def.tier,
    stacks: 1,
    scale: 1,
    hpMax: adv.hpMax,
    hpMarked: Math.max(0, adv.hpMax - adv.hp),
    stressMax: adv.stressMax,
    stressMarked: Math.max(0, adv.stressMax - adv.stress),
    fear: g.c.fear,
    partySize: g.pcs.size,
    patronDie: 6,
    comboDie: 6,
    ...extra,
  };
}

function parseFate(value: string): 'dead' | 'fled' | 'yielded' {
  const key = norm(value);
  if (['dead', 'derrotados', 'derrotado', 'muertos', 'muerto', 'killed'].includes(key)) return 'dead';
  if (['fled', 'huyen', 'huyo', 'huyeron', 'flee', 'se_van', 'se van', 'sevan', 'left'].includes(key)) return 'fled';
  if (['yielded', 'se rinden', 'se_rinden', 'rinden', 'rendido'].includes(key)) return 'yielded';
  if (['tregua', 'truce'].includes(key)) return 'yielded';
  throw new RuleError(`Resultado de combate desconocido: ${value}.`);
}

function parseAdvantage(value: number | string | string[] | undefined): number {
  if (value === undefined) return 0;
  if (typeof value === 'number') return Math.max(0, Math.trunc(value));
  if (Array.isArray(value)) return value.length;
  return value ? 1 : 0;
}

function rollBonus(adv: number, dis: number): -1 | 0 | 1 {
  if (adv > 0 && dis === 0) return 1;
  if (dis > 0 && adv === 0) return -1;
  if (adv > dis) return 1;
  if (dis > adv) return -1;
  return 0;
}

function findFeatureAction(
  def: AdversaryDef,
  query: string | undefined,
): { feature: Feature; action: ActionDef | undefined } {
  const features = def.features ?? [];
  if (!query) {
    const first = features.find((feature) => (feature.actions ?? []).length > 0) ?? features[0];
    if (!first) throw new RuleError(`${def.name} no tiene rasgos que activar.`);
    return { feature: first, action: first.actions[0] };
  }
  const key = norm(query);
  const feature = features.find(
    (entry) =>
      entry.id === query ||
      norm(entry.name) === key ||
      norm(entry.nameEn) === key ||
      norm(entry.name).startsWith(key) ||
      norm(entry.nameEn).startsWith(key),
  );
  if (feature) {
    const action =
      feature.actions.find(
        (entry) =>
          entry.id === query ||
          norm(entry.name) === key ||
          norm(entry.nameEn) === key,
      ) ?? feature.actions[0];
    return { feature, action };
  }
  for (const entry of features) {
    const action = entry.actions.find(
      (candidate) =>
        candidate.id === query ||
        norm(candidate.name) === key ||
        norm(candidate.nameEn) === key ||
        norm(candidate.name).startsWith(key) ||
        norm(candidate.nameEn).startsWith(key),
    );
    if (action) return { feature: entry, action };
  }
  const names = features.map((entry) => entry.name).join(', ');
  throw new RuleError(`${def.name} no tiene el rasgo "${query}". Rasgos: ${names || 'ninguno'}.`);
}

function actionEffects(feature: Feature, action: ActionDef): EffectDef[] {
  if (action.effects && action.effects.length > 0) {
    const ids = new Set(action.effects);
    return (feature.effects ?? []).filter((effect) => ids.has(effect.id));
  }
  return feature.effects ?? [];
}

function costValue(formula: string | undefined, vars: Vars): number {
  try {
    return Math.max(0, Math.trunc(evalNumber(formula ?? '0', vars)));
  } catch {
    return 0;
  }
}

function checkFocus(g: Game, extraFear: number): { usedFree: boolean; fear: number } {
  if (g.c.turn.freeMoves > 0) return { usedFree: true, fear: extraFear };
  const fear = 1 + extraFear;
  if (g.c.fear < fear) throw new RuleError(`No hay foco gratis ni Miedo suficiente (necesitas ${fear}).`);
  return { usedFree: false, fear };
}

function payFocus(
  g: Game,
  plan: { usedFree: boolean; fear: number },
  lines: string[],
): string {
  let note = '';
  if (plan.usedFree) {
    g.c.turn.freeMoves = Math.max(0, g.c.turn.freeMoves - 1);
    note = 'Usa 1 foco gratis';
  }
  if (plan.fear > 0) lines.push(...spendFear(g, plan.fear));
  return note;
}

function targetHasCondition(who: Character | AdversaryInstance, id: string): boolean {
  return who.conditions.some((condition) => condition.id === id);
}

function moveTokenTo(board: Board, id: string, spot: Square): void {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token) return;
  token.x = spot.x;
  token.y = spot.y;
}

function finishActivateBoard(g: Game, board: Board | null, id: string): void {
  if (!board) return;
  const token = board.tokens.find((entry) => entry.id === id);
  if (token) board.from[id] = { x: token.x, y: token.y };
  refreshBoard(g);
}

function adversaryReachError(
  g: Game,
  adversary: AdversaryInstance,
  targets: Character[],
  range: Range,
  still: boolean,
): RuleError {
  const board = g.c.scene.board!;
  const blockers = rivalBlockers(g, adversary);
  const alivePcs = [...g.pcs.values()].filter((pc) => pc.status === 'alive');
  const before = board.tokens.find((token) => token.id === adversary.id) ?? { x: 0, y: 0 };
  const unreachable = targets.filter(
    (target) => target && !spotToHit(board, adversary.id, [target.id], range, { still, blockers }),
  );
  const target = [...(unreachable.length > 0 ? unreachable : targets)].sort((a, b) => {
    const tokenA = board.tokens.find((entry) => entry.id === a.id);
    const tokenB = board.tokens.find((entry) => entry.id === b.id);
    const da = tokenA ? gap(before, tokenA) : 0;
    const db = tokenB ? gap(before, tokenB) : 0;
    return db - da;
  })[0];
  const targetToken = target ? board.tokens.find((entry) => entry.id === target.id) : undefined;
  const distance = targetToken ? gap(before, targetToken) : 0;
  const reachable = alivePcs.filter((pc) =>
    spotToHit(board, adversary.id, [pc.id], range, { still, blockers }),
  );
  const reachText =
    reachable.length > 0
      ? `Con su avance sí alcanza a ${joinNames(reachable.map((pc) => pc.name))}.`
      : 'No alcanza a ningún personaje. Acércalo con mover: gasta su foco.';
  return new RuleError(
    `${adversary.name} no alcanza a ${target?.name ?? 'su objetivo'}: está a ${distance} casilla${distance === 1 ? '' : 's'}. ${reachText}`,
  );
}

function conditionAppliesForAdversaryBonus(
  conditions: readonly import('../shared/types.ts').EffectWhen[],
  key: string,
  types: readonly DamageType[],
  vars: Vars,
): boolean {
  const relevant =
    key.startsWith('roll.')
      ? ['roll', 'weapon', 'duality', 'compare']
      : key.startsWith('damage.')
        ? ['weapon', 'damage', 'roll', 'compare']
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
    } else if (condition.type === 'roll') {
      if (condition.kinds.length > 0 && !condition.kinds.includes('attack')) return false;
    } else if (condition.type === 'weapon') {
      continue;
    } else if (condition.type === 'duality') {
      // La bonificación del adversario se calcula antes de la tirada.
    } else {
      return false;
    }
  }
  return true;
}

function adversaryEffectBonus(
  g: Game,
  adversary: AdversaryInstance,
  def: AdversaryDef,
  key: 'roll.bonus' | 'damage.bonus',
  types: readonly DamageType[],
): number {
  const sources: { changes: { key: string; op: string; value: string }[]; when: import('../shared/types.ts').EffectWhen[]; stacks: number; vars: Record<string, number> }[] = [];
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
  for (const active of adversary.effects ?? []) {
    sources.push({
      changes: active.changes ?? [],
      when: active.when ?? [],
      stacks: active.stacks ?? 1,
      vars: { ...(active.vars ?? {}) },
    });
  }
  let total = 0;
  for (const source of sources) {
    const vars = adversaryVars(g, adversary, def, { stacks: source.stacks, ...source.vars });
    for (const change of source.changes) {
      if (change.key !== key) continue;
      if (!conditionAppliesForAdversaryBonus(source.when, key, types, vars)) continue;
      try {
        const value = evalNumber(change.value, vars);
        if (change.op === 'subtract' || change.op === 'downgrade') total -= value;
        else if (change.op === 'multiply') total *= value;
        else if (change.op === 'override') total = value;
        else total += value;
      } catch {
        // Ignora fórmulas ajenas a la ficha.
      }
    }
  }
  return total;
}

function rollAdversaryDamage(
  g: Game,
  adversary: AdversaryInstance,
  def: AdversaryDef,
  formula: string,
  types: readonly DamageType[],
  crit: boolean,
  vars: Vars,
): DamageRoll {
  const base = rollDamage(formula, vars, { crit, types }, g.rng);
  const bonus = adversaryEffectBonus(g, adversary, def, 'damage.bonus', types);
  if (bonus === 0) return base;
  return {
    ...base,
    flat: base.flat + bonus,
    total: base.total + bonus,
    text: `${base.text}${bonus > 0 ? ` + ${bonus}` : ` - ${Math.abs(bonus)}`}`,
  };
}

function joinSpanish(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

function cleanAlias(value: string): string {
  let text = value.replace(/\s+/g, ' ').trim();
  let previous = '';
  while (text && text !== previous) {
    previous = text;
    text = text
      .replace(/^\d+[ºª°]?\s*[.):-]?\s*/, '')
      .replace(/^(?:unos|unas|una|un|los|las|la|el)(?:\s+|$)/i, '')
      .trim();
  }
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface CombatantSpec {
  name: string;
  count?: number;
  alias?: string;
  range?: string;
}

export interface CombatStartResult extends OpResult {
  budget: number;
}

export function startCombat(
  g: Game,
  list: CombatantSpec[],
  environment?: string | null,
  theme?: BoardTheme | string | null,
): CombatStartResult {
  if (!list || list.length === 0) throw new RuleError('Indica los adversarios del combate.');
  let env: EnvironmentDef | undefined;
  let envWarning = '';
  if (environment) {
    try {
      env = findEnvironment(g, environment);
    } catch {
      envWarning = `No se encontró el entorno "${environment}"; el combate empieza sin entorno.`;
    }
  }
  const inCombat = g.c.scene.kind === 'combat';
  const existing = inCombat ? [...g.c.scene.adversaries] : [];
  const created: AdversaryInstance[] = [];
  const groups: { name: string; count: number }[] = [];
  const encounterList: { type: string; tier: number; count: number }[] = [];
  const current = [...existing];

  for (const item of list) {
    const def = findAdversaryDef(g, item.name);
    const count = Math.max(1, Math.trunc(item.count ?? 1));
    const baseName = (item.alias ? cleanAlias(item.alias) : '') || def.name;
    encounterList.push({ type: def.type, tier: def.tier, count });
    const sameBase = current.filter(
      (entry) => entry.defId === def.id && (entry.name === baseName || entry.name.startsWith(`${baseName} `)),
    );
    let maxNumber = 0;
    for (const entry of sameBase) {
      if (entry.name === baseName) {
        maxNumber = Math.max(maxNumber, 1);
        continue;
      }
      const match = entry.name.match(/(\d+)$/);
      if (match) maxNumber = Math.max(maxNumber, Number(match[1]));
    }
    const startNumber = maxNumber + 1;
    for (let index = 0; index < count; index++) {
      const numbered = count > 1 || startNumber > 1;
      const name = numbered ? `${baseName} ${startNumber + index}` : baseName;
      const adversary: AdversaryInstance = {
        id: g.newId(),
        defId: def.id,
        name,
        hp: def.hp,
        hpMax: def.hp,
        stress: def.stress,
        stressMax: def.stress,
        difficulty: def.difficulty,
        range: parseRange(item.range, 'close'),
        engaged: [],
        conditions: [],
        effects: [],
        used: {},
        tokens: {},
        defeated: false,
        known: false,
        fate: null,
        portrait: null,
      };
      created.push(adversary);
      current.push(adversary);
    }
    const group = groups.find((entry) => entry.name === baseName);
    if (group) group.count += count;
    else groups.push({ name: baseName, count });
  }

  g.c.scene.adversaries = inCombat ? current : created;
  g.c.scene.kind = 'combat';
  g.c.scene.environmentId = env
    ? env.id
    : inCombat
      ? g.c.scene.environmentId
      : null;
  if (!inCombat) {
    openBoard(g, theme);
  } else if (g.c.scene.board) {
    reinforceBoard(
      g,
      created.map((adversary) => ({ id: adversary.id, range: adversary.range })),
    );
  } else {
    openBoard(g, theme);
  }
  const budget = 3 * g.pcs.size + 2;
  let maxLevel = 1;
  for (const pc of g.pcs.values()) maxLevel = Math.max(maxLevel, pc.level);
  const partyTier = tierOf(maxLevel);
  const rating = rateEncounter(encounterList, g.pcs.size, partyTier);
  const totalCount = groups.reduce((sum, group) => sum + group.count, 0);
  const groupTexts = groups.map((group) => (group.count === 1 ? group.name : `${group.name} ×${group.count}`));
  const visible = `${totalCount === 1 ? 'Aparece' : 'Aparecen'}: ${joinSpanish(groupTexts)}`;
  const lines = [visible];
  const guide = joinSentences([
    visible,
    `Encuentro: costo ${rating.cost}, presupuesto ${rating.budget}, nivel ${rating.level}`,
    rating.note,
    envWarning,
    env ? `Entorno: ${env.name}` : '',
    env ? env.impulses : '',
  ]);
  event(g, 'combat', lines);
  const result = opResult(lines, guide) as CombatStartResult;
  Object.defineProperty(result, 'budget', { value: budget, enumerable: false });
  return result;
}

export interface ActivateInput {
  mode: 'attack' | 'feature';
  feature?: string;
  targets?: string[];
  adv?: number | string | string[];
  dis?: number | string | string[];
  experience?: string | number | boolean | null;
  callId?: string | null;
}

export function activate(
  g: Game,
  adversaryId: string,
  options: ActivateInput,
  callId: string | null = null,
): OpResult {
  let actorHint: string | null = null;
  for (const target of options.targets ?? []) {
    try {
      const found = resolveWho(g, target);
      if (isCharacter(found)) {
        actorHint = found.id;
        break;
      }
    } catch {
      // El objetivo se valida más abajo.
    }
  }
  const adversary = resolveWho(g, adversaryId, { actorId: actorHint });
  if (isCharacter(adversary)) throw new RuleError('activate necesita un adversario.');
  if (adversary.defeated) throw new RuleError(`${adversary.name} ya está derrotado.`);
  const def = g.ix.adversary(adversary.defId);
  if (!def) throw new RuleError(`Falta la definición de ${adversary.name}.`);

  let experienceName = '';
  let experienceBonus = 0;
  if (options.experience !== undefined && options.experience !== null && options.experience !== false) {
    if (typeof options.experience === 'number') {
      experienceBonus = options.experience;
    } else if (typeof options.experience === 'boolean') {
      experienceBonus = def.experiences[0]?.value ?? 0;
      experienceName = def.experiences[0]?.name ?? 'Experiencia';
    } else {
      const key = norm(options.experience);
      const found = def.experiences.find(
        (entry) => norm(entry.name) === key || norm(entry.name).startsWith(key),
      );
      if (!found) throw new RuleError(`${adversary.name} no tiene la Experiencia "${options.experience}".`);
      experienceBonus = found.value;
      experienceName = found.name;
    }
  }
  const experienceFear = options.experience ? 1 : 0;

  const targetRefs = options.targets ?? [];
  const resolvedTargets = resolveWhoList(g, targetRefs, { actorId: adversary.id });
  const downTargets = resolvedTargets.filter(
    (target): target is Character => isCharacter(target) && target.status !== 'alive',
  );
  const targets = resolvedTargets.filter(
    (target) => !(isCharacter(target) && target.status !== 'alive'),
  );
  if (resolvedTargets.length > 0 && targets.length === 0 && downTargets.length > 0) {
    throw new RuleError(`${downTargets[0]!.name} está caído; elige otro objetivo.`);
  }
  const vars = adversaryVars(g, adversary, def);
  const modeKey = norm(String(options.mode));
  const mode: 'attack' | 'feature' =
    modeKey === 'ataque' ? 'attack' : modeKey === 'rasgo' ? 'feature' : options.mode;

  if (mode === 'attack') {
    if (targets.length === 0) throw new RuleError('Elige a quién ataca el adversario.');
    if (targets.some((target) => !isCharacter(target))) {
      throw new RuleError('Un adversario solo ataca a personajes.');
    }
    const previous = g.c.turn.activated.filter((id) => id === adversary.id).length;
    if (previous >= relentlessCount(def)) {
      throw new RuleError(`${adversary.name} ya no puede recibir el foco otra vez este turno.`);
    }
    const focus = checkFocus(g, experienceFear);
    const board = g.c.scene.board ?? null;
    const still = targetHasCondition(adversary, 'restrained');
    if (board) {
      const blockers = rivalBlockers(g, adversary);
      const targetIds = (targets as Character[]).map((target) => target.id);
      const spot = spotToHit(board, adversary.id, targetIds, def.attack.range, { still, blockers });
      if (!spot) {
        throw adversaryReachError(g, adversary, targets as Character[], def.attack.range, still);
      }
      moveTokenTo(board, adversary.id, spot);
      board.from[adversary.id] = { x: spot.x, y: spot.y };
      refreshBoard(g);
    }
    const lines: string[] = [`${adversary.name} usa ${def.attack.name}`];
    const focusNote = payFocus(g, focus, lines);
    if (experienceName) lines.push(`${adversary.name} usa su Experiencia ${experienceName}`);
    g.c.turn.activated.push(adversary.id);
    const attackTypes = def.attack.damage.types;
    const bonus =
      def.attack.bonus +
      experienceBonus +
      adversaryEffectBonus(g, adversary, def, 'roll.bonus', attackTypes);
    const guideParts: string[] = [];
    const beforeLoop = lines.slice(1);
    const coverTargets = board
      ? (targets as Character[]).filter((target) => covered(board, adversary.id, target.id))
      : [];
    const coverNote =
      coverTargets.length > 0
        ? `Cobertura: ${joinNames(coverTargets.map((target) => target.name))} ${coverTargets.length === 1 ? 'está' : 'están'} a cubierto (desventaja).`
        : '';
    let firstTarget = true;
    for (const target of targets as Character[]) {
      const targetStart = lines.length;
      const sheet = sheetOf(target, g.ix);
      const adv = parseAdvantage(options.adv) + (targetHasCondition(target, 'vulnerable') ? 1 : 0);
      const cover = board && covered(board, adversary.id, target.id) ? 1 : 0;
      const dis =
        parseAdvantage(options.dis) +
        (targetHasCondition(target, 'hidden') ? 1 : 0) +
        cover;
      const gm = rollGm({ bonus, adv: rollBonus(adv, dis), evasion: sheet.evasion }, g.rng);
      const hit = gm.crit || gm.total >= sheet.evasion;
      const halfMarked = adversary.hpMax - adversary.hp >= Math.ceil(adversary.hpMax / 2);
      const formula =
        def.type === 'horde' && halfMarked && def.attack.damage.alt
          ? def.attack.damage.alt
          : def.attack.damage.formula;
      let damage: DamageRoll | null = null;
      if (hit) {
        damage = rollAdversaryDamage(g, adversary, def, formula, attackTypes, gm.crit, vars);
        lines.push(
          ...hitCharacter(
            g,
            target.id,
            damage,
            adversary.name,
            callId ?? options.callId ?? null,
            Boolean(def.attack.damage.direct),
          ),
        );
      }
      const targetLines = lines.slice(targetStart);
      const data: GmRollData = {
        type: 'gm',
        attackerId: adversary.id,
        attacker: adversary.name,
        action: def.attack.name,
        dice: gm.dice,
        d20: gm.d20,
        bonus,
        total: gm.total,
        targets: [{ id: target.id, name: target.name, evasion: sheet.evasion, hit }],
        crit: gm.crit,
        damage,
        lines: firstTarget ? [...beforeLoop, ...targetLines] : targetLines,
      };
      emit(g, {
        kind: 'roll',
        userId: null,
        characterId: null,
        text: `${adversary.name}: ${def.attack.name} (${gm.total})`,
        data,
      });
      guideParts.push(
        `${adversary.name} ataca a ${target.name} con ${def.attack.name}: ${gm.total}${gm.crit ? ' (crítico)' : ''}.`,
      );
      firstTarget = false;
    }
    if (!board && def.attack.range === 'melee') {
      adversary.range = 'melee';
      adversary.engaged = [...new Set((targets as Character[]).map((target) => target.id))];
    }
    if (board) finishActivateBoard(g, board, adversary.id);
    const guide = joinSentences([focusNote, coverNote, ...guideParts, ...lines]);
    return opResult(lines, guide);
  }

  const found = findFeatureAction(def, options.feature);
  const { feature, action } = found;
  const useName =
    feature.actions.length > 1 && action && action.name && action.name !== feature.name
      ? `${action.name} (${feature.name})`
      : feature.name;
  const triggered = feature.form === 'reaction' || feature.form === 'passive';
  if (!triggered) {
    const previous = g.c.turn.activated.filter((id) => id === adversary.id).length;
    if (previous >= relentlessCount(def)) {
      throw new RuleError(`${adversary.name} ya no puede recibir el foco otra vez este turno.`);
    }
  }
  const actionVars = adversaryVars(g, adversary, def);
  let actionFear = 0;
  const actionCosts: number[] = [];
  for (const cost of action?.costs ?? []) {
    const amount = costValue(cost.amount, actionVars);
    actionCosts.push(amount);
    if (amount <= 0) continue;
    if (cost.res === 'fear') actionFear += amount;
    else if (cost.res === 'stress' && adversary.stress < amount) {
      throw new RuleError(`${adversary.name} no tiene suficiente Estrés.`);
    } else if (cost.res === 'hp' && adversary.hp <= amount) {
      throw new RuleError(`${adversary.name} no tiene suficientes PV.`);
    } else if (cost.res === 'token') {
      const key = cost.from ?? feature.id;
      if (tokenCount(g, adversary, key, feature) < amount) {
        throw new RuleError(`No quedan fichas de ${tokenNameOf(g.ix, key, feature.name)}`);
      }
    }
  }
  if (action?.uses) {
    const max = costValue(action.uses.max, actionVars);
    if ((adversary.used[action.id] ?? 0) >= max) {
      throw new RuleError(`${useName}: ya lo usaste; vuelve con un descanso`);
    }
  }
  let focus: { usedFree: boolean; fear: number };
  if (triggered) {
    focus = { usedFree: false, fear: experienceFear + actionFear };
    if (g.c.fear < focus.fear) throw new RuleError(`No hay suficiente Miedo (necesitas ${focus.fear}).`);
  } else {
    focus = checkFocus(g, experienceFear + actionFear);
  }
  if (action?.save && targets.length === 0) throw new RuleError('Elige objetivos para la salvación.');
  const board = g.c.scene.board ?? null;
  const featureRange =
    action?.range !== undefined && action.range !== 'self'
      ? action.range
      : action && (action.roll || action.kind === 'attack') && action.target !== 'self'
        ? def.attack.range
        : undefined;
  if (board && action && featureRange && action.target !== 'self') {
    const boardTargets = targets.filter(isCharacter).map((target) => target.id);
    if (boardTargets.length > 0) {
      const blockers = rivalBlockers(g, adversary);
      const still = targetHasCondition(adversary, 'restrained');
      let spot = spotToHit(board, adversary.id, boardTargets, featureRange, {
        still,
        blockers,
      });
      if (!spot && !still) {
        const goals: Square[] = [];
        for (const id of boardTargets) {
          const targetToken = board.tokens.find((entry) => entry.id === id);
          if (targetToken) goals.push({ x: targetToken.x, y: targetToken.y });
        }
        spot = stepTowards(board, adversary.id, goals, blockers);
      }
      if (spot) {
        moveTokenTo(board, adversary.id, spot);
        board.from[adversary.id] = { x: spot.x, y: spot.y };
        refreshBoard(g);
      }
    }
  }
  const lines: string[] = [`${adversary.name} usa ${useName}`];
  const focusNote = payFocus(g, focus, lines);
  if (experienceName) lines.push(`${adversary.name} usa su Experiencia ${experienceName}`);
  if (!triggered) g.c.turn.activated.push(adversary.id);
  if (action) {
    for (let index = 0; index < (action.costs ?? []).length; index++) {
      const cost = action.costs![index]!;
      const amount = actionCosts[index] ?? 0;
      if (amount <= 0) continue;
      if (cost.res === 'stress') lines.push(...mark(g, adversary, 'stress', amount, feature.name));
      else if (cost.res === 'hp') lines.push(...mark(g, adversary, 'hp', amount, feature.name));
      else if (cost.res === 'token') {
        const key = cost.from ?? feature.id;
        lines.push(...spendTokens(g, adversary, key, amount, { feature, name: tokenNameOf(g.ix, key, feature.name) }));
      }
    }
    if (action.uses) adversary.used[action.id] = (adversary.used[action.id] ?? 0) + 1;
  }

  if (!action) {
    applyAdversaryEffects(g, adversary, def, feature, feature.effects ?? [], targets, lines);
    finishActivateBoard(g, board, adversary.id);
    event(g, 'effect', lines);
    return opResult(
      lines,
      joinSentences([focusNote, ...lines, feature.text]),
    );
  }

  const effects = actionEffects(feature, action);
  if (action.save) {
    let threatDamage: Threat['damage'] = null;
    if (action.damage) {
      const damage = rollAdversaryDamage(
        g,
        adversary,
        def,
        action.damage.formula,
        action.damage.types,
        false,
        actionVars,
      );
      threatDamage = {
        amount: damage.total,
        types: action.damage.types,
        direct: Boolean(action.damage.direct),
        roll: damage,
      };
    }
    const conditions: ActiveCondition[] = [];
    for (const effect of effects) {
      for (const status of effect.statuses ?? []) {
        conditions.push({
          id: status,
          name: conditionLabel(status),
          until: 'Hasta que se quite',
          from: adversary.name,
          scene: effect.duration === 'scene',
        });
      }
    }
    const marks: Threat['marks'] = [];
    for (const resource of action.resources ?? []) {
      if (resource.mode !== 'mark') continue;
      const res = norm(resource.res);
      if (res === 'hp' || res === 'stress' || res === 'armor' || res === 'hope') {
        marks.push({
          res: res as 'hp' | 'stress' | 'armor' | 'hope',
          amount: costValue(resource.formula, actionVars),
        });
      }
    }
    const threatEffects: ActiveEffect[] = effects.map((effect) => ({
      id: effect.id,
      name: effect.name,
      text: effect.text ?? feature.text,
      from: adversary.name,
      duration: effect.duration ?? 'scene',
      changes: effect.changes ?? [],
      armor: effect.armor,
      attack: effect.attack,
      when: effect.when ?? [],
      stacks: effect.stacks?.start ?? 1,
      vars: { ...actionVars },
    }));
    const threat: Threat = {
      from: adversary.name,
      damage: threatDamage,
      onSave: action.save.onSave,
      conditions,
      marks,
      effects: threatEffects,
    };
    const pendingList: PendingRoll[] = targets
      .filter((target): target is Character => isCharacter(target))
      .map((target) => ({
        type: 'roll',
        id: g.newId(),
        characterId: target.id,
        kind: 'reaction',
        trait: action.save!.trait,
        difficulty: action.save!.difficulty ?? adversaryDifficulty(g, adversary),
        why: `${adversary.name}: ${useName}`,
        adv: [],
        dis: [],
        mods: [],
        weaponId: null,
        action: null,
        scale: 1,
        targets: [adversary.id],
        suggested: [],
        helpers: [],
        stakes: null,
        threat,
        callId: callId ?? options.callId ?? null,
      }));
    push(g, pendingList);
    const reacting = targets.filter(isCharacter).map((target) => target.name);
    if (reacting.length > 0) {
      lines.push(`${joinNames(reacting)} ${reacting.length === 1 ? 'debe' : 'deben'} reaccionar`);
    }
    finishActivateBoard(g, board, adversary.id);
    event(g, 'effect', lines);
    return opResult(
      lines,
      `${joinSentences([focusNote, ...lines])}${feature.text ? `\n${sentence(feature.text)}` : ''}${action.text ? `\n${sentence(action.text)}` : ''}`,
    );
  }

  if (action.roll || (action.kind === 'attack' && action.damage)) {
    if (targets.length === 0) throw new RuleError('Elige objetivos para el ataque.');
    const actionTypes = action.damage?.types ?? def.attack.damage.types;
    const bonus =
      (action.roll?.bonus ?? def.attack.bonus) +
      experienceBonus +
      adversaryEffectBonus(g, adversary, def, 'roll.bonus', actionTypes);
    const guideParts: string[] = [];
    const beforeLoop = lines.slice(1);
    const coverTargets = board
      ? targets.filter(
          (target) => isCharacter(target) && covered(board, adversary.id, target.id),
        )
      : [];
    const coverNote =
      coverTargets.length > 0
        ? `Cobertura: ${joinNames(coverTargets.map((target) => target.name))} ${coverTargets.length === 1 ? 'está' : 'están'} a cubierto (desventaja).`
        : '';
    let firstTarget = true;
    for (const target of targets) {
      const targetStart = lines.length;
      const targetEvasion = isCharacter(target) ? sheetOf(target, g.ix).evasion : 0;
      const adv =
        parseAdvantage(options.adv) + (targetHasCondition(target, 'vulnerable') ? 1 : 0);
      const cover = board && isCharacter(target) && covered(board, adversary.id, target.id) ? 1 : 0;
      const dis =
        parseAdvantage(options.dis) + (targetHasCondition(target, 'hidden') ? 1 : 0) + cover;
      const gm = rollGm({ bonus, adv: rollBonus(adv, dis), evasion: targetEvasion }, g.rng);
      const hit = gm.crit || gm.total >= targetEvasion;
      let damage: DamageRoll | null = null;
      if (hit && action.damage) {
        damage = rollAdversaryDamage(
          g,
          adversary,
          def,
          action.damage.formula,
          actionTypes,
          gm.crit,
          actionVars,
        );
        if (isCharacter(target)) {
          lines.push(
            ...hitCharacter(
              g,
              target.id,
              damage,
              adversary.name,
              callId ?? options.callId ?? null,
              Boolean(action.damage.direct),
            ),
          );
        } else if (!target.defeated) {
          lines.push(...hitAdversary(g, target.id, damage, adversary.id));
        }
        applyAdversaryResources(g, adversary, feature, action, actionVars, [target], lines);
        applyAdversaryEffects(g, adversary, def, feature, effects, [target], lines);
      }
      const targetLines = lines.slice(targetStart);
      const data: GmRollData = {
        type: 'gm',
        attackerId: adversary.id,
        attacker: adversary.name,
        action: useName,
        dice: gm.dice,
        d20: gm.d20,
        bonus,
        total: gm.total,
        targets: [{ id: target.id, name: target.name, evasion: targetEvasion, hit }],
        crit: gm.crit,
        damage,
        lines: firstTarget ? [...beforeLoop, ...targetLines] : targetLines,
      };
      emit(g, {
        kind: 'roll',
        userId: null,
        characterId: null,
        text: `${adversary.name}: ${useName} (${gm.total})`,
        data,
      });
      guideParts.push(
        `${adversary.name} usa ${useName} contra ${target.name}: ${gm.total}${gm.crit ? ' (crítico)' : ''}`,
      );
      firstTarget = false;
    }
    if (!board && (action.range === 'melee' || (!action.range && def.attack.range === 'melee'))) {
      adversary.range = 'melee';
      adversary.engaged = [...new Set(targets.filter(isCharacter).map((target) => target.id))];
    }
    finishActivateBoard(g, board, adversary.id);
    return opResult(
      lines,
      `${joinSentences([focusNote, coverNote, ...guideParts, ...lines])}${feature.text ? `\n${sentence(feature.text)}` : ''}${action.text ? `\n${sentence(action.text)}` : ''}`,
    );
  }

  if (action.damage) {
    const recipients = targets.length > 0 ? targets : action.target === 'self' ? [adversary] : [];
    const damage = rollAdversaryDamage(
      g,
      adversary,
      def,
      action.damage.formula,
      action.damage.types,
      false,
      actionVars,
    );
    for (const target of recipients) {
      if (isCharacter(target)) {
        lines.push(
          ...hitCharacter(
            g,
            target.id,
            damage,
            adversary.name,
            callId ?? options.callId ?? null,
            Boolean(action.damage.direct),
          ),
        );
      } else if (target !== adversary && !target.defeated) {
        lines.push(...hitAdversary(g, target.id, damage, adversary.id));
      }
    }
  }
  applyAdversaryResources(g, adversary, feature, action, actionVars, targets, lines);
  applyAdversaryEffects(g, adversary, def, feature, effects, targets, lines);
  finishActivateBoard(g, board, adversary.id);
  event(g, 'effect', lines);
  return opResult(
    lines,
    `${joinSentences([focusNote, ...lines])}${feature.text ? `\n${sentence(feature.text)}` : ''}${action.text ? `\n${sentence(action.text)}` : ''}`,
  );
}

function applyAdversaryResources(
  g: Game,
  adversary: AdversaryInstance,
  feature: Feature,
  action: ActionDef,
  vars: Vars,
  targets: (Character | AdversaryInstance)[],
  lines: string[],
): void {
  if (!action.resources || action.resources.length === 0) return;
  const recipients = targets.length > 0 ? targets : action.target === 'self' ? [adversary] : [];
  for (const resource of action.resources) {
    const keyName = norm(resource.res);
    const amount = resource.full && keyName !== 'token' ? 999 : costValue(resource.formula, vars);
    for (const target of recipients) {
      if (resource.mode === 'mark') {
        if (keyName === 'hp' || keyName === 'stress' || keyName === 'armor') {
          lines.push(...mark(g, target, keyName, amount, action.name));
        } else if (keyName === 'hope') {
          if (isCharacter(target)) lines.push(...spendHope(g, target, amount, action.name));
        } else if (keyName === 'token') {
          const current = tokenCount(g, target, feature.id, feature);
          const spend = Math.min(current, amount);
          if (spend > 0) {
            target.tokens[feature.id] = current - spend;
            lines.push(`${target.name} gasta ${spend} ficha${spend === 1 ? '' : 's'}`);
          }
        }
      } else if (keyName === 'hp' || keyName === 'stress' || keyName === 'armor') {
        lines.push(...clear(g, target, keyName, amount, action.name));
      } else if (keyName === 'hope') {
        if (isCharacter(target)) lines.push(...gainHope(g, target, amount, action.name));
      } else if (keyName === 'token') {
        lines.push(...gainTokens(g, target, feature.id, amount, { full: Boolean(resource.full), feature }));
      }
    }
  }
}

function applyAdversaryEffects(
  g: Game,
  adversary: AdversaryInstance,
  def: AdversaryDef,
  feature: Feature,
  effects: EffectDef[],
  targets: (Character | AdversaryInstance)[],
  lines: string[],
): void {
  if (effects.length === 0) return;
  const recipients =
    targets.length > 0
      ? targets
      : feature.form === 'passive' || feature.form === 'reaction'
        ? []
        : [adversary];
  const vars = adversaryVars(g, adversary, def);
  for (const effect of effects) {
    for (const target of recipients) {
      const active: ActiveEffect = {
        id: effect.id,
        name: effect.name,
        text: effect.text ?? feature.text,
        from: adversary.name,
        duration: effect.duration ?? 'scene',
        changes: effect.changes ?? [],
        armor: effect.armor,
        attack: effect.attack,
        when: effect.when ?? [],
        stacks: effect.stacks?.start ?? 1,
        vars: { ...vars },
      };
      const existing = target.effects.findIndex((entry) => entry.id === active.id);
      if (existing >= 0) target.effects[existing] = active;
      else target.effects.push(active);
      for (const status of effect.statuses ?? []) {
        const label = conditionLabel(status);
        const shown = conditionLabel(status, isCharacter(target) ? target : undefined);
        if (addCondition(target, status, label, 'Hasta que se quite', active.from, active.duration === 'scene')) {
          lines.push(`${target.name} queda ${shown}`);
        }
      }
    }
  }
}

export function groupAttack(
  g: Game,
  ids: string[],
  targetRef: string,
  callId: string | null = null,
): OpResult {
  if (!ids || ids.length === 0) throw new RuleError('Indica los adversarios del ataque en grupo.');
  const target = resolveWho(g, targetRef);
  if (!isCharacter(target)) throw new RuleError('El objetivo del ataque en grupo debe ser un personaje.');
  const attackers = resolveWhoList(g, ids, { actorId: target.id, distinct: true }).map((who) => {
    if (isCharacter(who)) throw new RuleError('groupAttack necesita adversarios.');
    if (who.defeated) throw new RuleError(`${who.name} ya está derrotado.`);
    return who;
  });
  if (target.status !== 'alive') {
    throw new RuleError(`${target.name} está caído; elige otro objetivo.`);
  }
  const defs = attackers.map((attacker) => g.ix.adversary(attacker.defId));
  if (defs.some((def) => !def)) throw new RuleError('Falta la definición de un adversario.');
  const firstDef = defs[0]!;
  if (
    defs.some((def) => !def || def.type !== 'minion' || def.id !== firstDef.id)
  ) {
    throw new RuleError('El ataque en grupo solo vale para esbirros del mismo tipo.');
  }
  const board = g.c.scene.board ?? null;
  let active = attackers;
  const excluded: AdversaryInstance[] = [];
  let focus: { usedFree: boolean; fear: number } | null = null;
  if (board) {
    const original = attackers.map((attacker) => {
      const token = board.tokens.find((entry) => entry.id === attacker.id);
      return token
        ? {
            id: attacker.id,
            x: token.x,
            y: token.y,
            from: board.from[attacker.id] ? { ...board.from[attacker.id]! } : null,
          }
        : null;
    });
    try {
      const placements: Array<{ attacker: AdversaryInstance; spot: Square }> = [];
      for (const attacker of attackers) {
        const still = targetHasCondition(attacker, 'restrained');
        const spot = spotToHit(board, attacker.id, [target.id], firstDef.attack.range, {
          still,
          blockers: rivalBlockers(g, attacker),
        });
        if (!spot) {
          excluded.push(attacker);
          continue;
        }
        moveTokenTo(board, attacker.id, spot);
        placements.push({ attacker, spot });
      }
      if (placements.length === 0) {
        const first = attackers[0]!;
        throw adversaryReachError(
          g,
          first,
          [target],
          firstDef.attack.range,
          targetHasCondition(first, 'restrained'),
        );
      }
      focus = checkFocus(g, 0);
      active = placements.map((placement) => placement.attacker);
      for (const placement of placements) {
        board.from[placement.attacker.id] = {
          x: placement.spot.x,
          y: placement.spot.y,
        };
      }
      refreshBoard(g);
    } catch (error) {
      for (const entry of original) {
        if (!entry) continue;
        const token = board.tokens.find((item) => item.id === entry.id);
        if (token) {
          token.x = entry.x;
          token.y = entry.y;
        }
        if (entry.from) board.from[entry.id] = entry.from;
        else delete board.from[entry.id];
      }
      throw error;
    }
  } else {
    focus = checkFocus(g, 0);
  }
  const first = active[0]!;
  const cover =
    board && active.length > 0
      ? active.every((attacker) => covered(board, attacker.id, target.id))
      : false;
  const coverNote = cover
    ? `Cobertura: ${target.name} está a cubierto (desventaja).`
    : '';
  const excludedNote =
    excluded.length > 0
      ? `${joinNames(excluded.map((attacker) => attacker.name))} ${excluded.length === 1 ? 'se queda fuera' : 'se quedan fuera'}: no ${excluded.length === 1 ? 'llega' : 'llegan'} a ${target.name}.`
      : '';
  const targetSheet = sheetOf(target, g.ix);
  const gm = rollGm(
    { bonus: firstDef.attack.bonus, adv: cover ? -1 : 0, evasion: targetSheet.evasion },
    g.rng,
  );
  const hit = gm.crit || gm.total >= targetSheet.evasion;
  const lines: string[] = [];
  const focusNote = payFocus(g, focus!, lines);
  for (const attacker of active) {
    if (!g.c.turn.activated.includes(attacker.id)) g.c.turn.activated.push(attacker.id);
    if (!board) {
      attacker.range = 'melee';
      attacker.engaged = [target.id];
    }
  }
  let combined: DamageRoll | null = null;
  if (hit) {
    const dice: DamageRoll['dice'] = [];
    let flat = 0;
    let critBonus = 0;
    let total = 0;
    const types = new Set<DamageType>();
    const texts: string[] = [];
    for (const attacker of active) {
      const def = g.ix.adversary(attacker.defId);
      if (!def) continue;
      const vars = adversaryVars(g, attacker, def);
      const damage = rollDamage(
        def.attack.damage.formula,
        vars,
        { crit: gm.crit, types: def.attack.damage.types },
        g.rng,
      );
      dice.push(...damage.dice);
      flat += damage.flat;
      critBonus += damage.critBonus;
      total += damage.total;
      for (const type of damage.types) types.add(type);
      texts.push(damage.text);
    }
    combined = {
      text: texts.join(' + '),
      dice,
      flat,
      critBonus,
      total,
      types: [...types],
    };
    lines.push(...hitCharacter(g, target.id, combined, first.name, callId));
  } else {
    lines.push(`${target.name} esquiva el ataque en grupo`);
  }
  const data: GmRollData = {
    type: 'gm',
    attackerId: first.id,
    attacker: joinNames(active.map((entry) => entry.name)),
    action: 'Ataque en grupo',
    dice: gm.dice,
    d20: gm.d20,
    bonus: firstDef.attack.bonus,
    total: gm.total,
    targets: [{ id: target.id, name: target.name, evasion: targetSheet.evasion, hit }],
    crit: gm.crit,
    damage: combined,
    lines: [...lines],
  };
  emit(g, {
    kind: 'roll',
    userId: null,
    characterId: null,
    text: `Ataque en grupo contra ${target.name} (${gm.total})`,
    data,
  });
  if (board) {
    for (const attacker of active) finishActivateBoard(g, board, attacker.id);
  }
  return opResult(
    lines,
    joinSentences([
      focusNote,
      excludedNote,
      coverNote,
      `Ataque en grupo de ${joinNames(active.map((entry) => entry.name))} contra ${target.name}: ${gm.total}${gm.crit ? ' (crítico)' : ''}`,
      ...lines,
    ]),
  );
}

function nearestRivalId(
  g: Game,
  board: Board,
  who: Character | AdversaryInstance,
  from: Square,
): string | undefined {
  const rivalIds = isCharacter(who)
    ? g.c.scene.adversaries
        .filter((adversary) => !adversary.defeated && adversary.hp > 0)
        .map((adversary) => adversary.id)
    : [...g.pcs.values()].filter((pc) => pc.status === 'alive').map((pc) => pc.id);
  let best: { id: string; distance: number } | null = null;
  for (const rivalId of rivalIds) {
    const rival = board.tokens.find((entry) => entry.id === rivalId);
    if (!rival) continue;
    const distance = gap(from, rival);
    if (!best || distance < best.distance) best = { id: rivalId, distance };
  }
  return best?.id;
}

function rivalName(g: Game, id: string): string {
  return (
    g.pcs.get(id)?.name ??
    g.c.scene.adversaries.find((adversary) => adversary.id === id)?.name ??
    id
  );
}

export function move(
  g: Game,
  idRef: string,
  rangeValue: string | null | undefined,
  engaged?: string[] | string,
  square?: Square | null,
): OpResult {
  const who = resolveWho(g, idRef);
  const board = g.c.scene.board ?? null;
  const hasEngaged = Array.isArray(engaged) ? engaged.length > 0 : Boolean(engaged);
  const effectiveRange = rangeValue ?? (hasEngaged ? 'melee' : rangeValue);
  if (!board) {
    if (effectiveRange === null || effectiveRange === undefined) {
      throw new RuleError('Indica la distancia o la casilla.');
    }
    const range = parseRange(effectiveRange);
    const lines = [`${who.name} ahora está ${rangeName(range)}`];
    if (isCharacter(who)) return opResult(lines, joinSentences(lines));
    who.range = range;
    if (engaged !== undefined) {
      const list = Array.isArray(engaged) ? engaged : [engaged];
      who.engaged = list.map((entry) => {
        try {
          return resolveWho(g, entry).id;
        } catch {
          return entry;
        }
      });
      if (who.engaged.length > 0) {
        lines.push(`Se enfrenta a ${who.engaged.map((id) => g.pcs.get(id)?.name ?? id).join(', ')}`);
      }
    }
    event(g, 'combat', lines);
    return opResult(lines, joinSentences(lines));
  }

  const requestedRange =
    effectiveRange === null || effectiveRange === undefined ? null : parseRange(effectiveRange);
  refreshBoard(g);
  const token = board.tokens.find((entry) => entry.id === who.id);
  if (!token) throw new RuleError(`${who.name} no está en el tablero.`);
  const engagedIds =
    engaged !== undefined
      ? (Array.isArray(engaged) ? engaged : [engaged]).map((entry) => {
          try {
            return resolveWho(g, entry).id;
          } catch {
            return entry;
          }
        })
      : undefined;
  const blockers = rivalBlockers(g, who);
  let destination: Square;
  let referenceId: string | undefined;
  if (square) {
    const candidate = { x: Math.trunc(square.x), y: Math.trunc(square.y) };
    if (!freeSquare(board, candidate, who.id)) {
      throw new RuleError(`La casilla ${square.x},${square.y} no está libre o no se puede pisar.`);
    }
    destination = candidate;
  } else {
    if (!requestedRange) throw new RuleError('Indica la distancia o la casilla.');
    let targetId: string | undefined;
    if (engagedIds && engagedIds.length > 0) {
      targetId = engagedIds[0];
    } else {
      targetId = nearestRivalId(g, board, who, { x: token.x, y: token.y });
    }
    if (!targetId) {
      throw new RuleError(`No hay un rival en pie para medir la distancia de ${who.name}.`);
    }
    const spot = spotInBand(board, who.id, [targetId], requestedRange, blockers);
    if (!spot) {
      throw new RuleError(`No hay casilla libre ${rangeName(requestedRange)} para ${who.name}.`);
    }
    destination = spot;
    referenceId = targetId;
  }

  const oldFrom = board.from[who.id] ?? { x: token.x, y: token.y };
  const jumped = gap(oldFrom, destination) > 6;
  const lines: string[] = [];
  let focusNote = '';
  let reasonNote = '';
  let finalSquare: Square = destination;

  if (isCharacter(who)) {
    token.x = destination.x;
    token.y = destination.y;
    board.from[who.id] = { x: destination.x, y: destination.y };
  } else if (jumped) {
    const already = g.c.turn.activated.includes(who.id);
    let plan: { usedFree: boolean; fear: number } | null = null;
    if (!already) {
      try {
        plan = checkFocus(g, 0);
      } catch {
        plan = null;
      }
    }
    if (!already && plan) {
      token.x = destination.x;
      token.y = destination.y;
      board.from[who.id] = { x: destination.x, y: destination.y };
      focusNote = payFocus(g, plan, lines);
      if (!g.c.turn.activated.includes(who.id)) g.c.turn.activated.push(who.id);
    } else {
      const partial = stepTowards(board, who.id, [destination], blockers);
      if (partial) {
        token.x = partial.x;
        token.y = partial.y;
        finalSquare = partial;
      } else {
        finalSquare = { x: token.x, y: token.y };
      }
      if (gap(oldFrom, finalSquare) > 6) {
        board.from[who.id] = { x: finalSquare.x, y: finalSquare.y };
      }
      reasonNote = already
        ? 'Ya se activó este turno: avanza sin gastar foco.'
        : 'No hay foco para activarlo: avanza sin gastar foco.';
    }
  } else {
    token.x = destination.x;
    token.y = destination.y;
  }
  refreshBoard(g);

  let refId = referenceId;
  let refToken = refId ? board.tokens.find((entry) => entry.id === refId) : undefined;
  if (!refToken) {
    if (square && engagedIds && engagedIds.length > 0) {
      refId = engagedIds[0];
      refToken = refId ? board.tokens.find((entry) => entry.id === refId) : undefined;
    }
    if (!refToken) {
      refId = nearestRivalId(g, board, who, finalSquare);
      refToken = refId ? board.tokens.find((entry) => entry.id === refId) : undefined;
    }
  }
  let locationLine: string;
  if (refToken && refId) {
    const distance = gap(finalSquare, refToken);
    const range = rangeOfGap(distance);
    locationLine = `${who.name} queda ${rangeName(range)} ${range === 'melee' ? 'con' : 'de'} ${rivalName(g, refId)} (a ${distance} casilla${distance === 1 ? '' : 's'})`;
  } else {
    locationLine = `${who.name} cambia de lugar`;
  }
  lines.push(locationLine);
  event(g, 'combat', lines);
  return opResult(lines, joinSentences([focusNote, ...lines, reasonNote]));
}

function clearSceneToggles(g: Game): void {
  for (const pc of g.pcs.values()) {
    if (pc.toggles.length === 0) continue;
    const sheet = sheetOf(pc, g.ix);
    const sceneIds = new Set<string>();
    for (const entry of sheet.features) {
      for (const effect of entry.feature.effects ?? []) {
        if (effect.duration === 'scene') sceneIds.add(effect.id);
      }
    }
    pc.toggles = pc.toggles.filter((id) => !sceneIds.has(id));
  }
}

export function endCombat(g: Game, fateValue: string): OpResult {
  const key = norm(fateValue);
  const truce = ['tregua', 'truce'].includes(key);
  const leave = ['se_van', 'se van', 'sevan', 'left'].includes(key);
  const fate = parseFate(fateValue);
  const remaining = g.c.scene.adversaries.filter((adversary) => !adversary.defeated);
  const lines: string[] = [];
  for (const adversary of remaining) {
    adversary.defeated = true;
    adversary.fate = fate;
    if (fate === 'dead') adversary.hp = 0;
  }
  if (remaining.length > 0) {
    if (fate === 'fled') lines.push(leave ? 'Los que quedaban se van' : 'Los que quedaban huyen');
    else if (fate === 'yielded') lines.push(truce ? 'Hay tregua' : 'Los que quedaban se rinden');
  }
  lines.push('Fin del combate');
  if (g.c.scene.kind === 'combat') g.c.scene.kind = 'exploration';
  g.c.scene.board = null;
  clearSceneToggles(g);
  g.c.turn.spotlight = 'players';
  g.c.turn.freeMoves = 0;
  g.c.turn.activated = [];
  event(g, 'combat', lines);
  return opResult(lines, joinSentences(lines));
}

export interface NewSceneInput {
  title?: string;
  titulo?: string;
  place?: string;
  lugar?: string;
  text?: string;
  descripcion?: string;
  kind?: SceneKind;
  tipo?: string;
  image?: string | null;
  imagen?: string | null;
  environmentId?: string | null;
  environment?: string | null;
  entorno?: string | null;
  adversaries?: AdversaryInstance[];
  adversarios?: AdversaryInstance[];
  inside?: string | null;
  direction?: string | null;
  distance?: string | null;
}

function normalizeSceneKind(value: string | undefined): SceneKind {
  if (!value) return 'exploration';
  const key = norm(value);
  const map: Record<string, SceneKind> = {
    exploration: 'exploration',
    exploracion: 'exploration',
    social: 'social',
    combat: 'combat',
    combate: 'combat',
    travel: 'travel',
    viaje: 'travel',
    rest: 'rest',
    descanso: 'rest',
  };
  if (map[key]) return map[key]!;
  throw new RuleError(`Tipo de escena desconocido: ${value}.`);
}

export function newScene(g: Game, scene: NewSceneInput): OpResult {
  const title = scene.title ?? scene.titulo ?? 'Nueva escena';
  const place = scene.place ?? scene.lugar ?? '';
  const text = scene.text ?? scene.descripcion ?? '';
  const kind = normalizeSceneKind(scene.kind ?? scene.tipo);
  const image = scene.image ?? scene.imagen ?? null;
  let env: EnvironmentDef | undefined;
  let envWarning = '';
  const envQuery = scene.environmentId ?? scene.environment ?? scene.entorno ?? null;
  if (envQuery) {
    try {
      env = findEnvironment(g, envQuery);
    } catch {
      envWarning = `No se encontró el entorno "${envQuery}"; la escena empieza sin entorno.`;
    }
  }
  if (place) {
    const region = ensureRegion(g.c);
    let note = findPlace(g.c, place);
    if (!note) {
      note = {
        id: g.newId(),
        kind: 'place',
        title: place,
        text,
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: g.now,
        createdAt: g.now,
        seen: [g.c.chapter.number],
      };
      g.c.journal.push(note);
    } else {
      if (note.secret) {
        const moved = [note.hidden, note.text]
          .map((part) => part?.trim())
          .filter((part): part is string => Boolean(part));
        if (moved.length > 0) note.hidden = moved.join('\n');
        note.secret = false;
        note.text = text;
        note.updatedAt = g.now;
      }
      addSeen(note, g.c.chapter.number);
      if (!note.createdAt) note.createdAt = g.now;
    }
    putPlace(g.c, note.id, {
      inside: scene.inside,
      direction: scene.direction,
      distance: scene.distance,
      linkFrom: region.hereId,
    });
    arrive(g.c, note.id);
  }

  const nextScene: Scene = {
    id: g.newId(),
    title,
    place,
    text,
    kind,
    image,
    environmentId: env?.id ?? null,
    adversaries: scene.adversaries ?? scene.adversarios ?? [],
    board: null,
    startedAt: g.now,
  };

  for (const pc of g.pcs.values()) {
    const antes = sheetOf(pc, g.ix);
    pc.conditions = pc.conditions.filter((condition) => !condition.scene);
    pc.effects = pc.effects.filter((effect) => effect.duration !== 'scene');
    clampMarks(g, pc, antes);
  }
  clearSceneToggles(g);
  g.c.scene = nextScene;
  g.c.turn.spotlight = 'players';
  g.c.turn.freeMoves = 0;
  g.c.turn.activated = [];
  g.c.turn.pending = null;
  g.c.turn.queue = [];
  emit(g, {
    kind: 'scene',
    userId: null,
    characterId: null,
    text: `${title}${place ? ` — ${place}` : ''}`,
    data: { type: 'scene', title, place, image },
  });
  const lines = [`Escena: ${title}${place ? ` (${place})` : ''}`];
  const guide = joinSentences([
    `${title}${place ? ` en ${place}` : ''}`,
    text,
    envWarning,
    env ? `Entorno: ${env.name}` : '',
    env ? env.impulses : '',
    (g.c.chapter.plays ?? 0) >= 5
      ? 'Si con esto terminó una parte de la historia, ciérrala ahora con cerrar_capitulo.'
      : '',
  ]);
  return opResult(lines, guide);
}

const CONDITION_NAME_ERROR =
  'La condición lleva un nombre corto, como Vulnerable o Envenenado; lo demás va en la narración.';

export function setCondition(
  g: Game,
  whoRef: string,
  name: string,
  on: boolean,
  until?: string,
): OpResult {
  const who = resolveWho(g, whoRef);
  const split = splitConditionName(name);
  if (on && !isShortConditionName(split.name)) throw new RuleError(CONDITION_NAME_ERROR);
  const id = normalizeConditionId(split.name);
  const label = conditionLabel(split.name);
  const shown = conditionLabel(split.name, isCharacter(who) ? who : undefined);
  const explicitUntil = until && until.trim() ? until : undefined;
  const effectiveUntil = explicitUntil ?? split.until;
  if (on && isCharacter(who)) {
    const sheet = sheetOf(who, g.ix);
    if (sheet.immuneTo.includes(id)) {
      const lines = [`${who.name} es inmune a ${shown}`];
      return opResult(lines, joinSentences(lines));
    }
  }
  const known = ['vulnerable', 'restrained', 'hidden', 'unconscious'].includes(id);
  const lines: string[] = [];
  if (on) {
    const existing = who.conditions.find((condition) => condition.id === id);
    if (existing) {
      if (effectiveUntil) existing.until = effectiveUntil;
    } else {
      who.conditions.push({
        id,
        name: label,
        until: effectiveUntil ?? 'Hasta que se quite',
        from: 'Motor',
        scene: false,
      });
      lines.push(known ? `${who.name} queda ${shown}` : `${who.name} tiene un estado nuevo: ${label}`);
    }
  } else {
    if (removeCondition(who, id)) {
      lines.push(known ? `${who.name} deja de estar ${shown}` : `${who.name} ya no tiene el estado ${label}`);
    }
  }
  if (lines.length > 0) event(g, 'condition', lines);
  return opResult(lines, lines.length > 0 ? joinSentences(lines) : `Sin cambios en ${who.name}.`);
}

export function harm(
  g: Game,
  whoRef: string,
  formula: string | number,
  types: string | readonly DamageType[] | undefined,
  direct: boolean,
  from: string,
  callId: string | null = null,
): OpResult {
  let actorHint: string | null = null;
  try {
    const source = resolveWho(g, from);
    if (isCharacter(source)) actorHint = source.id;
  } catch {
    actorHint = null;
  }
  const target = resolveWho(g, whoRef, { actorId: actorHint });
  if (isCharacter(target) && target.status !== 'alive') {
    throw new RuleError(`${target.name} está caído; elige otro objetivo.`);
  }
  const damageTypes = parseTypes(types);
  let vars: Vars = { ...emptySheetVars(), scale: 1, stacks: 1 };
  try {
    const source = resolveWho(g, from);
    if (isCharacter(source)) vars = varsOf(source, sheetOf(source, g.ix));
    else if (isCharacter(target)) vars = varsOf(target, sheetOf(target, g.ix));
  } catch {
    if (isCharacter(target)) vars = varsOf(target, sheetOf(target, g.ix));
  }
  const damage = rollDamage(String(formula), vars, { crit: false, types: damageTypes }, g.rng);
  let result;
  if (isCharacter(target)) {
    result = hitCharacter(g, target.id, damage, from, callId, direct);
  } else {
    result = hitAdversary(g, target.id, damage, from);
  }
  const lines = [...result];
  event(g, 'hp', lines);
  return opResult(lines, result.guide);
}

function normalizeResourceName(res: string): string {
  const key = norm(res);
  if (['hp', 'pv', 'salud'].includes(key)) return 'hp';
  if (['stress', 'estres'].includes(key)) return 'stress';
  if (['armor', 'armadura'].includes(key)) return 'armor';
  if (['hope', 'esperanza'].includes(key)) return 'hope';
  if (['fear', 'miedo'].includes(key)) return 'fear';
  return key;
}

export function adjust(
  g: Game,
  whoRef: string,
  res: string,
  delta: number,
  from = '',
): OpResult {
  const who = resolveWho(g, whoRef);
  const resource = normalizeResourceName(res);
  const amount = Math.trunc(delta);
  const lines: string[] = [];
  if (resource === 'fear') {
    lines.push(...(amount >= 0 ? gainFear(g, amount, from) : spendFear(g, -amount, from)));
  } else if (resource === 'hope') {
    if (!isCharacter(who)) throw new RuleError('Solo los personajes tienen Esperanza.');
    if (amount >= 0) lines.push(...gainHope(g, who, amount, from));
    else lines.push(...mark(g, who, 'hope', -amount, from));
  } else if (amount >= 0) {
    lines.push(...clear(g, who, resource, amount, from));
  } else {
    lines.push(...mark(g, who, resource, -amount, from));
  }
  event(g, 'hp', lines);
  return opResult(lines, lines.length > 0 ? joinSentences(lines) : 'Sin cambios.');
}

export interface CountdownOp {
  action?: string;
  op?: string;
  do?: string;
  hacer?: string;
  id?: string;
  name?: string;
  nombre?: string;
  start?: number;
  now?: number;
  pasos?: number;
  steps?: number;
  by?: number;
  kind?: string;
  tipo?: string;
  loop?: boolean;
  repite?: boolean;
  effect?: string;
  al_llegar?: string;
  secret?: boolean;
  secreta?: boolean;
}

function countdownKind(value: string | undefined): 'each' | 'progress' | 'consequence' | 'manual' | 'longRest' {
  if (!value) return 'progress';
  const key = norm(value);
  const map: Record<string, 'each' | 'progress' | 'consequence' | 'manual' | 'longRest'> = {
    each: 'each',
    cada_tirada: 'each',
    'cada tirada': 'each',
    progress: 'progress',
    progreso: 'progress',
    consequence: 'consequence',
    consecuencia: 'consequence',
    manual: 'manual',
    longrest: 'longRest',
    descanso: 'longRest',
    descanso_largo: 'longRest',
  };
  if (map[key]) return map[key]!;
  throw new RuleError(`Tipo de cuenta regresiva desconocido: ${value}.`);
}

export function countdown(g: Game, op: CountdownOp): OpResult {
  const action = norm(op.action ?? op.op ?? op.do ?? op.hacer ?? '');
  if (['crear', 'create', 'new', 'nueva', 'nuevo'].includes(action)) {
    const name = op.name ?? op.nombre;
    if (!name) throw new RuleError('Indica el nombre de la cuenta regresiva.');
    const start = Math.max(0, Math.trunc(op.start ?? op.now ?? op.pasos ?? 4));
    const cd = {
      id: g.newId(),
      name,
      now: start,
      start,
      kind: countdownKind(op.kind ?? op.tipo),
      loop: Boolean(op.loop ?? op.repite),
      effect: op.effect ?? op.al_llegar ?? '',
      secret: Boolean(op.secret ?? op.secreta),
    };
    g.c.countdowns.push(cd);
    const lines = cd.secret ? [] : [`Cuenta regresiva ${cd.name}: ${cd.start}`];
    if (lines.length > 0) event(g, 'countdown', lines);
    const guide = joinSentences([
      cd.secret ? `Cuenta regresiva secreta ${cd.name}: ${cd.start}` : lines[0] ?? '',
      cd.effect ? `Al llegar a 0: ${cd.effect}` : '',
    ]);
    return opResult(lines, guide);
  }
  if (['avanzar', 'advance', 'tick', 'bajar'].includes(action)) {
    const query = op.id ?? op.name ?? op.nombre;
    if (!query) throw new RuleError('Indica la cuenta regresiva que quieres avanzar.');
    const key = norm(query);
    const index = g.c.countdowns.findIndex(
      (cd) =>
        cd.id === query ||
        norm(cd.name) === key ||
        norm(cd.name).startsWith(key),
    );
    if (index < 0) throw new RuleError(`No se encontró la cuenta regresiva "${query}".`);
    const cd = g.c.countdowns[index]!;
    const by = Math.max(0, Math.trunc(op.by ?? op.pasos ?? op.steps ?? 1));
    const result = advance(cd, by);
    g.c.countdowns[index] = result.cd;
    const lines = cd.secret ? [] : [`${cd.name}: ${result.cd.now}`];
    if (result.fired) {
      if (!cd.secret) lines.push(`La cuenta regresiva ${cd.name} se cumple`);
      if (lines.length > 0) event(g, 'countdown', lines);
      return opResult(
        lines,
        joinSentences([
          `${cd.secret ? `Cuenta secreta: ${cd.name}` : cd.name} llega a 0`,
          cd.effect,
          result.cd.loop ? `Vuelve a ${result.cd.start}` : '',
        ]),
      );
    }
    if (lines.length > 0) event(g, 'countdown', lines);
    return opResult(lines, `${cd.name} baja a ${result.cd.now}.`);
  }
  if (['quitar', 'remove', 'delete', 'borrar'].includes(action)) {
    const query = op.id ?? op.name ?? op.nombre;
    if (!query) throw new RuleError('Indica la cuenta regresiva que quieres quitar.');
    const key = norm(query);
    const index = g.c.countdowns.findIndex(
      (cd) =>
        cd.id === query ||
        norm(cd.name) === key ||
        norm(cd.name).startsWith(key),
    );
    if (index < 0) throw new RuleError(`No se encontró la cuenta regresiva "${query}".`);
    const [removed] = g.c.countdowns.splice(index, 1);
    const lines = removed!.secret ? [] : [`Se quita la cuenta regresiva ${removed!.name}`];
    if (lines.length > 0) event(g, 'countdown', lines);
    return opResult(lines, lines.length > 0 ? joinSentences(lines) : `Se quita la cuenta secreta ${removed!.name}.`);
  }
  throw new RuleError('Indica qué hacer con la cuenta regresiva: crear, avanzar o quitar.');
}

export interface GiveInput {
  item?: string;
  itemId?: string;
  objeto?: string;
  qty?: number;
  quantity?: number;
  cantidad?: number;
  gold?: number | { handfuls?: number; bags?: number; chests?: number };
  oro?: number;
  handfuls?: number;
  puñados?: number;
}

type GiveTarget =
  | { kind: 'item'; id: string; name: string }
  | { kind: 'weapon'; id: string; name: string }
  | { kind: 'armor'; id: string; name: string };

function findGiveTarget(g: Game, query: string): GiveTarget | null {
  const key = norm(query);
  const items = g.ix.pack.items ?? [];
  const item =
    items.find((entry) => norm(entry.name) === key || norm(entry.nameEn) === key) ??
    items.find((entry) => entry.id === query);
  if (item) return { kind: 'item', id: item.id, name: item.name };
  const weapons = g.ix.pack.weapons ?? [];
  const weapon =
    weapons.find((entry) => norm(entry.name) === key || norm(entry.nameEn) === key) ??
    weapons.find((entry) => entry.id === query);
  if (weapon) return { kind: 'weapon', id: weapon.id, name: weapon.name };
  const armors = g.ix.pack.armors ?? [];
  const armor =
    armors.find((entry) => norm(entry.name) === key || norm(entry.nameEn) === key) ??
    armors.find((entry) => entry.id === query);
  if (armor) return { kind: 'armor', id: armor.id, name: armor.name };
  return null;
}

function receiveThing(
  g: Game,
  pc: Character,
  query: string,
  qty: number,
  lines: string[],
): void {
  const target = findGiveTarget(g, query);
  if (target?.kind === 'item') {
    const existing = pc.items.find((item) => item.defId === target.id);
    if (existing) existing.qty += qty;
    else {
      pc.items.push({
        id: g.newId(),
        defId: target.id,
        name: target.name,
        qty,
        note: '',
      });
    }
    lines.push(receivedLine(pc.name, qty, target.name));
    return;
  }
  if (target?.kind === 'weapon' || target?.kind === 'armor') {
    const already =
      target.kind === 'weapon'
        ? pc.equip.primary === target.id ||
          pc.equip.secondary === target.id ||
          (pc.equip.stowed ?? []).includes(target.id)
        : pc.equip.armor === target.id || (pc.equip.stowed ?? []).includes(target.id);
    if (already) {
      lines.push(`${pc.name} ya lleva ${target.name}`);
      return;
    }
    if (target.kind === 'weapon') {
      const stowed = (pc.equip.stowed ?? []).filter((id) => g.ix.weapon(id) !== undefined);
      if (stowed.length >= 2) {
        const names = stowed.map((id) => g.ix.weapon(id)?.name ?? id);
        throw new RuleError(
          `${pc.name} ya guarda dos armas: ${joinNames(names)}. Tiene que soltar una antes.`,
        );
      }
    }
    pc.equip.stowed.push(target.id);
    lines.push(`${pc.name} guarda ${target.name}`);
    return;
  }
  pc.items.push({
    id: g.newId(),
    defId: null,
    name: query.trim(),
    qty,
    note: '',
  });
  lines.push(receivedLine(pc.name, qty, query.trim()));
}

function receivedLine(who: string, qty: number, thing: string): string {
  return qty === 1 ? `${who} recibe ${thing}` : `${who} recibe ${thing} ×${qty}`;
}

/** Lo que lleva con ese nombre; entre varios iguales, el que cumpla `prefers`. */
export function findCarried(
  pc: Character,
  ix: ContentIndex,
  thing: string,
  prefers?: (row: GearRow) => boolean,
): GearRow {
  const rows = gearOf(pc, ix);
  const key = norm(thing);
  const exact = rows.filter((row) => norm(row.name) === key);
  const loose = key
    ? rows.filter((row) => {
        const name = norm(row.name);
        return name.length > 0 && (name.includes(key) || key.includes(name));
      })
    : [];
  const oneName = new Set(loose.map((row) => norm(row.name))).size === 1;
  const same = exact.length > 0 ? exact : oneName ? loose : [];
  const found = same.find((row) => prefers?.(row) ?? true) ?? same[0];
  if (found) return found;
  const names = [...new Set(rows.map((row) => row.name))];
  throw new RuleError(
    `${pc.name} no lleva «${thing}». Lleva: ${names.length > 0 ? names.join(', ') : 'nada'}.`,
  );
}

export function take(
  g: Game,
  characterId: string,
  thing: string,
  qty = 1,
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes reciben objetos u oro.');
  const row = findCarried(pc, g.ix, thing, (entry) => !entry.on);
  let line = '';
  if (row.kind === 'item') {
    const index = (pc.items ?? []).findIndex((item) => item.id === row.id);
    if (index < 0) throw new RuleError(`${pc.name} no lleva «${thing}».`);
    const item = pc.items[index]!;
    const removed = Math.min(item.qty, Math.max(1, Math.trunc(qty)));
    const left = item.qty - removed;
    if (left <= 0) pc.items.splice(index, 1);
    else pc.items[index] = { ...item, qty: left };
    line =
      removed > 1
        ? `${pc.name} ya no lleva ${row.name} ×${removed}`
        : `${pc.name} ya no lleva ${row.name}`;
  } else {
    const result = gearChange(pc, g.ix, row.key, 'drop', { danger: false, freeStress: 0 });
    if (!result.ok) throw new RuleError(result.reason);
    pc.equip = result.equip;
    pc.items = result.items;
    line = `${pc.name} ya no lleva ${row.name}`;
  }
  const lines = [line];
  event(g, 'gold', lines);
  return opResult(lines, joinSentences(lines));
}

function normalizeGold(gold: Character['gold']): Character['gold'] {
  let handfuls = gold.handfuls + gold.bags * 10 + gold.chests * 100;
  handfuls = Math.max(0, Math.min(100, handfuls));
  return {
    handfuls: handfuls % 10,
    bags: Math.floor(handfuls / 10) % 10,
    chests: Math.floor(handfuls / 100),
  };
}

export function give(
  g: Game,
  characterId: string,
  thing: string | number | GiveInput,
  extraQty = 1,
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes reciben objetos u oro.');
  const lines: string[] = [];
  if (typeof thing === 'number') {
    const total = pc.gold.handfuls + pc.gold.bags * 10 + pc.gold.chests * 100 + thing;
    if (total < 0) throw new RuleError(`${pc.name} no tiene suficiente oro.`);
    pc.gold = normalizeGold({ handfuls: total, bags: 0, chests: 0 });
    lines.push(`${pc.name} ${thing >= 0 ? 'recibe' : 'entrega'} ${Math.abs(thing)} puñado${Math.abs(thing) === 1 ? '' : 's'} de oro`);
  } else if (typeof thing === 'string') {
    const qty = Math.max(1, Math.trunc(extraQty));
    receiveThing(g, pc, thing, qty, lines);
  } else if (thing && typeof thing === 'object') {
    const itemQuery = thing.item ?? thing.itemId ?? thing.objeto;
    const gold = thing.gold ?? thing.oro ?? thing.handfuls ?? thing.puñados;
    if (itemQuery) {
      const qty = Math.max(1, Math.trunc(thing.qty ?? thing.quantity ?? thing.cantidad ?? 1));
      receiveThing(g, pc, itemQuery, qty, lines);
    }
    if (gold !== undefined) {
      let delta = 0;
      if (typeof gold === 'number') delta = Math.trunc(gold);
      else {
        delta =
          Math.trunc(gold.handfuls ?? 0) +
          Math.trunc(gold.bags ?? 0) * 10 +
          Math.trunc(gold.chests ?? 0) * 100;
      }
      const total = pc.gold.handfuls + pc.gold.bags * 10 + pc.gold.chests * 100 + delta;
      if (total < 0) throw new RuleError(`${pc.name} no tiene suficiente oro.`);
      pc.gold = normalizeGold({ handfuls: total, bags: 0, chests: 0 });
      lines.push(`${pc.name} ${delta >= 0 ? 'recibe' : 'entrega'} ${Math.abs(delta)} puñado${Math.abs(delta) === 1 ? '' : 's'} de oro`);
    }
  }
  if (lines.length === 0) throw new RuleError('Indica qué objeto u oro dar.');
  event(g, 'gold', lines);
  return opResult(lines, joinSentences(lines));
}

export interface NoteInput {
  id?: string;
  kind?: string;
  tipo?: string;
  title?: string;
  titulo?: string;
  text?: string;
  texto?: string;
  hidden?: string;
  oculto?: string;
  state?: string;
  estado?: string;
  knownBy?: string;
  saben?: string;
  secret?: boolean;
  secreto?: boolean;
  portrait?: string | null;
  retrato?: string | null;
  goals?: string[];
  doneGoals?: string[];
  role?: string;
  bond?: { tier: BondTier | string; with?: string[]; why: string };
  inside?: string | null;
  direction?: string | null;
  distance?: string | null;
}

function normalizeJournalKind(value: string | undefined): JournalKind {
  if (!value) return 'fact';
  const key = norm(value);
  const map: Record<string, JournalKind> = {
    npc: 'npc',
    pnj: 'npc',
    place: 'place',
    lugar: 'place',
    quest: 'quest',
    mision: 'quest',
    fact: 'fact',
    hecho: 'fact',
  };
  if (map[key]) return map[key]!;
  throw new RuleError(`Tipo de nota desconocido: ${value}.`);
}

function addSeen(entry: JournalEntry, chapter: number): void {
  const seen = Array.isArray(entry.seen) ? [...entry.seen] : [];
  if (!seen.includes(chapter)) seen.push(chapter);
  entry.seen = seen;
}

function isDoneQuestState(state: string): boolean {
  return ['done', 'hecha', 'hecho', 'completada', 'completado', 'cerrada', 'cerrado', 'resuelta', 'resuelto', 'completed'].includes(
    norm(state),
  );
}

function titleWords(title: string): string[] {
  return words(title).filter((word) => {
    const letters = word.replace(/[^\p{L}\p{N}]/gu, '');
    return letters.length >= 4 && /^\p{Lu}/u.test(word);
  });
}

function wordKey(word: string): string {
  return word.normalize('NFC').toLowerCase();
}

function resolveInsidePlaceId(c: Game['c'], inside: string | null | undefined): string | undefined {
  if (!inside) return undefined;
  const byId = c.journal.find((entry) => entry.kind === 'place' && entry.id === inside);
  if (byId) return byId.id;
  const byTitle = findPlace(c, inside);
  if (byTitle) return byTitle.id;
  return c.region?.places.find((place) => place.id === inside)?.id;
}

export function markMentions(g: Game, text: string): void {
  if (!text || !text.trim()) return;
  const region = ensureRegion(g.c);
  const npcs = g.c.journal.filter((entry) => entry.kind === 'npc');
  const owners = new Map<string, Set<string>>();
  for (const npc of npcs) {
    for (const word of words(npc.title ?? '')) {
      const letters = word.replace(/[^\p{L}\p{N}]/gu, '');
      if (letters.length < 4) continue;
      const key = wordKey(word);
      const set = owners.get(key) ?? new Set<string>();
      set.add(npc.id);
      owners.set(key, set);
    }
  }
  const paragraphs = text
    .split(/\r?\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) paragraphs.push(text);
  for (const entry of npcs) {
    if (entry.secret || !entry.title) continue;
    const uniqueWords = titleWords(entry.title).filter(
      (word) => (owners.get(wordKey(word))?.size ?? 0) === 1,
    );
    const matched = paragraphs.filter((paragraph) => {
      if (containsPhrase(paragraph, entry.title)) return true;
      return uniqueWords.some((word) => namesPattern([word], 'u').test(paragraph));
    });
    if (matched.length === 0) continue;
    addSeen(entry, g.c.chapter.number);
    const dialogue = matched.some((paragraph) => paragraph.includes('—'));
    if (!entry.placeId || dialogue) entry.placeId = region.hereId ?? null;
  }
}

export function note(g: Game, entry: NoteInput): OpResult {
  const title = entry.title ?? entry.titulo;
  if (!title) throw new RuleError('Indica el título de la nota.');
  const region = ensureRegion(g.c);
  const key = norm(title);
  const existing = g.c.journal.find((item) => norm(item.title) === key || item.id === entry.id);
  const kind = normalizeJournalKind(entry.kind ?? entry.tipo ?? existing?.kind);
  const secret = entry.secret ?? entry.secreto ?? existing?.secret ?? false;
  const text = entry.text ?? entry.texto ?? existing?.text ?? '';
  const hidden = entry.hidden ?? entry.oculto ?? existing?.hidden;
  const isNew = !existing;
  const textChanged = isNew || existing.text !== text;
  const state = entry.state ?? entry.estado ?? existing?.state ?? '';
  const knownBy = entry.knownBy ?? entry.saben ?? existing?.knownBy ?? '';
  const portrait = entry.portrait ?? entry.retrato ?? existing?.portrait ?? null;
  let preparedBond: { tier: BondTier; why: string; targets: Character[] } | null = null;
  if (entry.bond) {
    const why = entry.bond.why?.trim();
    if (!why) throw new RuleError('El trato necesita un motivo en trato.motivo.');
    const tier = tratoDe(entry.bond.tier);
    if (!tier) throw new RuleError(`Grado de trato desconocido: ${entry.bond.tier}.`);
    let targets: Character[];
    if (entry.bond.with && entry.bond.with.length > 0) {
      const seen = new Set<string>();
      targets = [];
      for (const ref of entry.bond.with) {
        const who = resolveWho(g, ref);
        if (!isCharacter(who)) throw new RuleError(`El trato solo se anota con personajes: ${ref}.`);
        if (!seen.has(who.id)) {
          seen.add(who.id);
          targets.push(who);
        }
      }
    } else {
      targets = [...g.pcs.values()];
    }
    preparedBond = { tier, why, targets };
  }
  let record: JournalEntry;
  if (existing) {
    existing.kind = kind;
    existing.title = title;
    existing.text = text;
    if (hidden !== undefined) existing.hidden = hidden;
    existing.state = state;
    existing.knownBy = knownBy;
    existing.secret = secret;
    existing.portrait = portrait;
    existing.updatedAt = g.now;
    record = existing;
  } else {
    record = {
      id: entry.id ?? g.newId(),
      kind,
      title,
      text,
      ...(hidden !== undefined ? { hidden } : {}),
      state,
      knownBy,
      secret,
      portrait,
      updatedAt: g.now,
    };
    g.c.journal.push(record);
  }

  if (entry.role !== undefined) {
    const role = entry.role.trim();
    if (role) record.role = role;
    else delete record.role;
  }

  const goalsProvided = Array.isArray(entry.goals) && entry.goals.length > 0;
  const doneGoalsProvided = Array.isArray(entry.doneGoals) && entry.doneGoals.length > 0;
  if (goalsProvided || doneGoalsProvided) {
    const goals: QuestGoal[] = record.goals ? [...record.goals] : [];
    const merge = (raw: string, done: boolean): void => {
      const goalText = raw.trim();
      if (!goalText) return;
      const goalKey = textKey(goalText);
      const found = goals.find((goal) => textKey(goal.text) === goalKey || goal.id === raw);
      if (found) {
        if (done) found.done = true;
        return;
      }
      goals.push({ id: g.newId(), text: goalText, done });
    };
    for (const goal of entry.goals ?? []) merge(goal, false);
    for (const goal of entry.doneGoals ?? []) merge(goal, true);
    record.goals = goals;
  }
  if (kind === 'quest' && isDoneQuestState(state) && record.goals?.length) {
    record.goals = record.goals.map((goal) => ({ ...goal, done: true }));
  }

  if (preparedBond) {
    const { tier, why, targets } = preparedBond;
    const bonds: NpcBond[] = record.bonds ? [...record.bonds] : [];
    for (const target of targets) {
      const index = bonds.findIndex((bond) => bond.characterId === target.id);
      if (index < 0) {
        if (tier === 'neutral') continue;
        bonds.push({
          characterId: target.id,
          tier,
          why,
          history: [{ tier, why, chapter: g.c.chapter.number, at: g.now }],
        });
      } else {
        const current = bonds[index]!;
        if (current.tier !== tier) {
          bonds[index] = {
            ...current,
            tier,
            why,
            history: [
              ...(current.history ?? []),
              { tier, why, chapter: g.c.chapter.number, at: g.now },
            ],
          };
        } else {
          bonds[index] = { ...current, why };
        }
      }
    }
    if (bonds.length > 0) record.bonds = bonds;
  }

  if (kind === 'npc') {
    const insidePlaceId = resolveInsidePlaceId(g.c, entry.inside);
    if (isNew) {
      record.placeId = insidePlaceId ?? region.hereId ?? null;
    } else if (entry.inside !== undefined && entry.inside !== null && entry.inside !== '') {
      record.placeId = insidePlaceId ?? region.hereId ?? null;
    }
  }
  addSeen(record, g.c.chapter.number);
  if (!record.createdAt) record.createdAt = g.now;

  if (kind === 'place') {
    putPlace(g.c, record.id, {
      inside: entry.inside,
      direction: entry.direction,
      distance: entry.distance,
      linkFrom: region.hereId,
    });
  }

  const lines = secret ? [] : isNew || textChanged ? [`Nota: ${record.title}`] : [];
  if (lines.length > 0) event(g, 'journal', lines);
  const goalText = record.goals?.length
    ? `Metas: ${record.goals.map((goal) => `${goal.done ? '[x]' : '[ ]'} ${goal.text}`).join('; ')}`
    : '';
  const bondsText = record.bonds?.length
    ? `Trato: ${record.bonds
        .map((bond) => `${g.pcs.get(bond.characterId)?.name ?? 'personaje'}: ${NOMBRE_TRATO[bond.tier] ?? bond.tier} (${bond.why})`)
        .join('; ')}`
    : '';
  return opResult(
    lines,
    joinSentences([
      `${isNew ? 'Nota creada' : 'Nota actualizada'}: ${record.title} (${record.kind})`,
      record.text,
      record.hidden ? `Solo tú: ${record.hidden}` : '',
      record.role ? `Papel: ${record.role}` : '',
      record.state ? `Estado: ${record.state}` : '',
      goalText,
      bondsText,
      record.knownBy ? `Lo saben: ${record.knownBy}` : '',
      record.secret ? '[secreta]' : '',
    ]),
  );
}

export interface CloseChapterInput {
  nextTitle: string;
  summary: string;
  moments: string[];
  title?: string;
}

export function closeChapter(g: Game, input: CloseChapterInput): OpResult {
  const current = g.c.chapter;
  const record: ChapterRecord = {
    number: current.number,
    title: current.title.trim() ? current.title : (input.title ?? ''),
    summary: input.summary,
    moments: [...input.moments],
    closedAt: g.now,
  };
  g.c.chapters = [...(g.c.chapters ?? []), record];
  const number = current.number + 1;
  g.c.chapter = { number, title: input.nextTitle, plays: 0 };
  const line = `Comienza el capítulo ${number}: ${input.nextTitle}`;
  emit(g, {
    kind: 'chapter',
    userId: null,
    characterId: null,
    text: line,
    data: null,
  });
  return opResult([line], `${line}.`);
}
