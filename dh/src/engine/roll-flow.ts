import type {
  ActionRef,
  AttackOption,
  Character,
  DamageRoll,
  DamageType,
  DualityOutcome,
  Part,
  PendingRoll,
  Range,
  RollData,
  RollKind,
  Sheet,
  Threat,
  Trait,
} from '../shared/types.ts';
import { TRAITS } from '../shared/types.ts';
import { applyActionSuccess, approachOnMeleeRoll } from './actions.ts';
import { covered } from './board.ts';
import { advance, tickFor } from './countdown.ts';
import { rollDamage } from './damage.ts';
import { RuleError } from './error.ts';
import { rollFormula } from './formula.ts';
import type { Vars } from './formula.ts';
import {
  adversaryDifficulty,
  emit,
  findPc,
  isCharacter,
  joinNames,
  joinSentences,
  opResult,
  sentence,
  pruneInvalidPending,
  push,
  removePending,
  resolveWho,
} from './game.ts';
import type { Game, OpResult } from './game.ts';
import { hitAdversary, hitCharacter } from './hits.ts';
import { dentroDeAlcance, distanceTo, reachOf } from './reach.ts';
import { clear, gainFear, gainHope, mark, spendHope } from './resources.ts';
import { placeToHit } from './table-board.ts';
import {
  bonusesFor,
  sheetOf,
  tierOf,
  varsOf,
} from './sheet.ts';
import type { Bonuses } from './sheet.ts';
import type { DualityResult } from './rolls.ts';
import {
  outcomeName,
  rollDuality,
  settle,
  spotlightAfter,
} from './rolls.ts';

const TRAIT_LABEL: Record<Trait, string> = {
  agility: 'Agilidad',
  strength: 'Fuerza',
  finesse: 'Destreza',
  instinct: 'Instinto',
  presence: 'Presencia',
  knowledge: 'Conocimiento',
};

const DISTANCIA_TEXTO: Record<Range, string> = {
  melee: 'cuerpo a cuerpo',
  veryClose: 'muy cerca',
  close: 'cerca',
  far: 'lejos',
  veryFar: 'muy lejos',
};

function normalizeKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseTrait(value: string | undefined): Trait | undefined {
  if (!value) return undefined;
  const key = normalizeKey(value);
  if ((TRAITS as readonly string[]).includes(key)) return key as Trait;
  const aliases: Record<string, Trait> = {
    agilidad: 'agility',
    fuerza: 'strength',
    destreza: 'finesse',
    instinto: 'instinct',
    presencia: 'presence',
    conocimiento: 'knowledge',
  };
  return aliases[key];
}

function highestTrait(traits: Record<Trait, number>): Trait {
  let best: Trait = TRAITS[0];
  let value = traits[best];
  for (const trait of TRAITS) {
    if (traits[trait] > value) {
      best = trait;
      value = traits[trait];
    }
  }
  return best;
}

function sources(value: string | string[] | number | undefined): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.filter((entry) => typeof entry === 'string' && entry.length > 0);
  if (typeof value === 'number') {
    const count = Math.max(0, Math.trunc(value));
    return Array.from({ length: count }, () => 'Ventaja');
  }
  return value ? [value] : [];
}

export interface AskRollTraitEntry {
  character?: string;
  characterId?: string;
  personaje?: string;
  who?: string;
  id?: string;
  name?: string;
  nombre?: string;
  trait?: string;
  rasgo?: string;
}

export type AskRollTraits = Record<string, string> | Array<AskRollTraitEntry | string> | string;

function traitOverrides(g: Game, input: AskRollTraits | undefined): Map<string, Trait> {
  const map = new Map<string, Trait>();
  if (!input) return map;
  const add = (who: unknown, rawTrait: unknown): void => {
    if (typeof who !== 'string' || !who.trim()) return;
    if (typeof rawTrait !== 'string') return;
    const trait = parseTrait(rawTrait);
    if (!trait) return;
    let pc = g.pcs.get(who);
    if (!pc) {
      try {
        const found = resolveWho(g, who);
        if (isCharacter(found)) pc = found;
      } catch {
        return;
      }
    }
    if (pc) map.set(pc.id, trait);
  };
  if (Array.isArray(input)) {
    for (const entry of input as unknown[]) {
      if (Array.isArray(entry)) {
        add(entry[0], entry[1]);
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as AskRollTraitEntry;
      add(
        item.characterId ?? item.character ?? item.personaje ?? item.who ?? item.id ?? item.name ?? item.nombre,
        item.trait ?? item.rasgo,
      );
    }
  } else if (typeof input === 'object') {
    for (const [who, trait] of Object.entries(input)) add(who, trait);
  }
  return map;
}

function mergeBonusDice(
  roll: DualityResult,
  bonuses: Bonuses,
  vars: Vars,
  difficulty: number | null,
  rng: Game['rng'],
): DualityResult {
  if (bonuses.dice.length === 0) return roll;
  let extraTotal = 0;
  const extraParts: Part[] = [];
  for (const entry of bonuses.dice) {
    const rolled = rollFormula(entry.formula, vars, rng);
    extraTotal += rolled.total;
    extraParts.push({ label: entry.label, value: rolled.total });
  }
  const updated = {
    ...roll,
    parts: [...roll.parts, ...extraParts],
    total: roll.total + extraTotal,
  };
  return difficulty !== null ? { ...settle(updated, difficulty) } : updated;
}

function settleOutcome(roll: DualityResult, difficulty: number | null): { roll: DualityResult; outcome: DualityOutcome } {
  let settledRoll = roll;
  let outcome = settledRoll.outcome;
  if (outcome === null && difficulty !== null) {
    settledRoll = { ...settle(settledRoll, difficulty) };
    outcome = settledRoll.outcome;
  }
  if (outcome === null) outcome = 'fail';
  return { roll: settledRoll, outcome };
}

const OUTCOME_RANK: Record<string, number> = {
  crit: 5,
  successHope: 4,
  successFear: 3,
  failHope: 2,
  failFear: 1,
  success: 3,
  fail: 1,
};

function betterRoll(
  own: DualityResult,
  ownOutcome: DualityOutcome,
  partner: DualityResult,
  partnerOutcome: DualityOutcome,
): 'own' | 'partner' {
  const ownRank = OUTCOME_RANK[ownOutcome] ?? 0;
  const partnerRank = OUTCOME_RANK[partnerOutcome] ?? 0;
  if (ownRank !== partnerRank) return ownRank > partnerRank ? 'own' : 'partner';
  return own.total >= partner.total ? 'own' : 'partner';
}

function sumDamageRolls(own: DamageRoll, partner: DamageRoll, types: readonly DamageType[]): DamageRoll {
  return {
    text: `${own.text} + ${partner.text}`,
    dice: [...own.dice, ...partner.dice],
    flat: own.flat + partner.flat,
    critBonus: own.critBonus + partner.critBonus,
    total: own.total + partner.total,
    types: [...types],
  };
}

const MANUAL_STOPWORDS = new Set(
  (
    'gasta gastar usa usar marca marcar paga pagar cuesta costar cuenta de del la el los las un una unos unas y o u a al para por con sin en se su sus lo le les que como cada vez mas si no te tu tus este esta estos estas ese esa eso es son ser sea hace hacer haz realiza realizar inflige infligir inflija causa causar cause recibe recibir reciba sufre sufrir sufra debe deben deber puede pueden poder objetivo objetivos personaje personajes criatura criaturas accion acciones ataque ataques atacar ataca tirada tiradas tira tirar dado dados exito exitos fallo fallos falla fallar logra lograr logre dano danos fisico fisica fisicos fisicas magico magica magicos magicas esperanza miedo estres pv punto puntos vida vidas armadura armaduras ranura ranuras escena escenas turno turnos descanso descansos ronda rondas poco poca todos todas todo toda otro otra otros otras mismo misma propio propia menos tambien solo sola recupera recuperar recupere cura curar cure libera liberar libere quita quitar quite anade anadir gana ganar gane pierde perder pierda reduce reducir arma armas disparo disparar proyectil proyectiles distancia lejana lejano lejanas lejanos cercana cercano cercanas cercanos lejos cerca muy cuerpo mano manos rango alcance lanza lanzar lanza'
  ).split(/\s+/),
);

function hasManualExtra(text: string): boolean {
  if (!text.trim()) return false;
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[*_`#>]/g, ' ')
    .replace(/\(?\s*@?[a-z]+\s*\)?d\d+/g, ' ')
    .replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/g, ' ')
    .replace(/\b\d+\b/g, ' ');
  const words = plain.split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  return words.some((word) => !MANUAL_STOPWORDS.has(word));
}

export interface AskRollInput {
  characters?: string[] | string;
  characterIds?: string[];
  characterId?: string;
  character?: string;
  who?: string | string[];
  trait?: string;
  difficulty?: number | null;
  why?: string;
  motivo?: string;
  kind?: RollKind;
  adv?: string | string[] | number;
  dis?: string | string[] | number;
  mods?: Part[];
  weaponId?: string | null;
  action?: ActionRef | null;
  scale?: number;
  targets?: string[];
  suggested?: string[];
  stakes?: { success: string; failure: string } | null;
  threat?: Threat | null;
  callId?: string | null;
  leader?: string;
  traits?: AskRollTraits;
}

export function askRoll(g: Game, o: AskRollInput): OpResult {
  const names: string[] = [];
  const add = (value: string | string[] | undefined): void => {
    if (Array.isArray(value)) names.push(...value);
    else if (typeof value === 'string' && value.length > 0) names.push(value);
  };
  add(o.characters);
  add(o.who);
  if (o.characterIds) names.push(...o.characterIds);
  if (o.characterId) names.push(o.characterId);
  if (o.character) names.push(o.character);
  if (names.length === 0 && !o.leader) throw new RuleError('Indica qué personaje debe tirar.');

  const requested: Character[] = [];
  for (const name of names) {
    const pc = g.pcs.get(name) ?? findPc(g, name);
    if (!requested.some((entry) => entry.id === pc.id)) requested.push(pc);
  }
  let leader: Character | undefined;
  if (o.leader !== undefined && o.leader !== '') {
    const found = resolveWho(g, o.leader);
    if (!isCharacter(found)) throw new RuleError('Quien encabeza debe ser un personaje.');
    leader = found;
    if (leader.status === 'alive' && !requested.some((entry) => entry.id === leader!.id)) {
      requested.push(leader);
    }
  }
  const excluded = requested.filter((pc) => pc.status !== 'alive');
  const pcs = requested.filter((pc) => pc.status === 'alive');
  if (pcs.length === 0) {
    const who = joinNames(excluded.map((pc) => pc.name));
    throw new RuleError(`${who ? `${who} no está${excluded.length === 1 ? '' : 'n'} en pie` : 'Ningún personaje puede tirar'}.`);
  }
  const overrides = traitOverrides(g, o.traits);
  if (Array.isArray(o.traits) && o.traits.some((entry) => typeof entry === 'string')) {
    const traitList = o.traits;
    pcs.forEach((pc, index) => {
      const raw = traitList[index];
      if (typeof raw === 'string') {
        const trait = parseTrait(raw);
        if (trait && !overrides.has(pc.id)) overrides.set(pc.id, trait);
      }
    });
  }
  const fallbackTrait =
    parseTrait(o.trait) ?? (typeof o.traits === 'string' ? parseTrait(o.traits) : undefined);
  const kind: RollKind = o.kind ?? 'action';
  const adv = sources(o.adv);
  const dis = sources(o.dis);
  const usedTargets = new Set<string>();
  const actorHint = leader?.id ?? requested[0]?.id ?? null;
  const targets = (o.targets ?? []).map((target) => {
    try {
      const resolved = resolveWho(g, target, { actorId: actorHint, exclude: usedTargets });
      usedTargets.add(resolved.id);
      return resolved.id;
    } catch {
      return target;
    }
  });
  const makePending = (
    pc: Character,
    pendingKind: RollKind,
    trait: Trait,
    group?: { id: string; leaderId: string },
  ): PendingRoll => {
    const isLeader = !group || pc.id === group.leaderId;
    return {
      type: 'roll',
      id: g.newId(),
      characterId: pc.id,
      kind: pendingKind,
      trait,
      difficulty: o.difficulty ?? null,
      why: o.why ?? o.motivo ?? 'Tirada',
      adv: [...adv],
      dis: [...dis],
      mods: (o.mods ?? []).map((part) => ({ ...part })),
      weaponId: o.weaponId ?? null,
      action: o.action ?? null,
      scale: o.scale ?? 1,
      targets: [...targets],
      suggested: [...(o.suggested ?? [])],
      helpers: [],
      stakes: isLeader ? (o.stakes ?? null) : null,
      threat: isLeader ? (o.threat ?? null) : null,
      callId: o.callId ?? null,
      ...(group ? { group } : {}),
    };
  };

  const groupActive = Boolean(
    leader && leader.status === 'alive' && pcs.length > 1 && pcs.some((pc) => pc.id === leader!.id),
  );
  if (groupActive && leader) {
    const group = { id: g.newId(), leaderId: leader.id };
    const others = pcs.filter((pc) => pc.id !== leader!.id);
    const pendingList: PendingRoll[] = [];
    for (const pc of others) {
      const sheet = sheetOf(pc, g.ix);
      const trait = overrides.get(pc.id) ?? highestTrait(sheet.traits);
      pendingList.push(makePending(pc, 'reaction', trait, group));
    }
    const leaderSheet = sheetOf(leader, g.ix);
    const leaderTrait =
      overrides.get(leader.id) ?? fallbackTrait ?? highestTrait(leaderSheet.traits);
    pendingList.push(makePending(leader, 'action', leaderTrait, group));
    push(g, pendingList);
    const lines = pendingList.map((pending) => {
      const pc = g.pcs.get(pending.characterId)!;
      return `${pc.name} debe ${pending.kind === 'reaction' ? 'reaccionar con' : 'tirar'} ${TRAIT_LABEL[pending.trait]}`;
    });
    const excludedText =
      excluded.length > 0
        ? `${joinNames(excluded.map((pc) => pc.name))} ${excluded.length === 1 ? 'queda' : 'quedan'} fuera: no ${excluded.length === 1 ? 'está' : 'están'} en pie`
        : '';
    const rollTexts = pendingList.map((pending) => {
      const pc = g.pcs.get(pending.characterId)!;
      return `${pc.name} ${pending.kind === 'reaction' ? 'reacciona con' : 'tira'} ${TRAIT_LABEL[pending.trait]}${pending.difficulty !== null ? ` contra ${pending.difficulty}` : ''}`;
    });
    const guide = joinSentences([excludedText, ...rollTexts, pendingList[0]!.why]);
    return opResult(lines, guide);
  }

  const pendingList: PendingRoll[] = pcs.map((pc) => {
    const sheet = sheetOf(pc, g.ix);
    const trait =
      overrides.get(pc.id) ?? fallbackTrait ?? highestTrait(sheet.traits);
    return makePending(pc, kind, trait);
  });
  push(g, pendingList);
  const lines = pcs.map((pc) => `${pc.name} debe tirar ${TRAIT_LABEL[pendingList.find((p) => p.characterId === pc.id)!.trait]}`);
  const first = pendingList[0]!;
  const excludedText =
    excluded.length > 0
      ? `${joinNames(excluded.map((pc) => pc.name))} ${excluded.length === 1 ? 'queda' : 'quedan'} fuera: no ${excluded.length === 1 ? 'está' : 'están'} en pie`
      : '';
  const rollText = `${joinNames(pcs.map((pc) => pc.name))} ${pcs.length === 1 ? 'debe' : 'deben'} tirar ${TRAIT_LABEL[first.trait]}${first.difficulty !== null ? ` contra ${first.difficulty}` : ''}`;
  const guide = joinSentences([excludedText, rollText, first.why]);
  return opResult(lines, guide);
}

export interface AttackExtra {
  adv?: string | string[] | number;
  dis?: string | string[] | number;
  mods?: Part[];
  why?: string;
  action?: ActionRef | null;
  scale?: number;
  stakes?: { success: string; failure: string } | null;
  callId?: string | null;
  suggested?: string[];
  validateReach?: boolean;
}

export function attack(
  g: Game,
  characterId: string,
  weaponId: string | null,
  targets: string[],
  extra: AttackExtra = {},
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes atacan.');
  if (pc.status !== 'alive') throw new RuleError(`${pc.name} no puede atacar ahora mismo.`);
  const sheet = sheetOf(pc, g.ix);
  let option = weaponId
    ? sheet.attacks.find((entry) => entry.id === weaponId || entry.slot === weaponId)
    : sheet.attacks.find((entry) => entry.slot === 'primary') ?? sheet.attacks.find((entry) => entry.slot === 'unarmed');
  if (!option && (weaponId === null || weaponId === 'unarmed' || weaponId === 'form')) {
    option = sheet.attacks.find((entry) => entry.slot === 'unarmed' || entry.slot === 'form');
  }
  if (!option) throw new RuleError(`No tienes disponible el arma ${weaponId ?? 'principal'}.`);
  if (!targets || targets.length === 0) throw new RuleError('Elige al menos un objetivo.');
  const usedTargets = new Set<string>();
  const resolvedWho = targets.map((target) => {
    const found = resolveWho(g, target, { actorId: pc.id, exclude: usedTargets });
    usedTargets.add(found.id);
    return found;
  });
  const downTargets = resolvedWho.filter(
    (target): target is Character => isCharacter(target) && target.status !== 'alive',
  );
  const activeTargets = resolvedWho.filter(
    (target) => !(isCharacter(target) && target.status !== 'alive'),
  );
  if (activeTargets.length === 0 && downTargets.length > 0) {
    throw new RuleError(`${downTargets[0]!.name} está caído; elige otro objetivo.`);
  }
  const board = g.c.scene.board ?? null;
  const restrained = pc.conditions.some((condition) => condition.id === 'restrained');
  if (board) {
    placeToHit(g, pc, activeTargets.map((target) => target.id), option.range, {
      still: restrained,
      label: option.name,
    });
  } else if (extra.validateReach) {
    const reach = reachOf(option.range, { rolls: true, restrained });
    for (const target of activeTargets) {
      const adversary = g.c.scene.adversaries.find((entry) => entry.id === target.id);
      if (!adversary) continue;
      const distance = distanceTo(adversary, pc.id);
      if (!dentroDeAlcance(reach, distance)) {
        throw new RuleError(
          `${adversary.name} está ${DISTANCIA_TEXTO[distance]} y con ${option.name} llegas hasta ${DISTANCIA_TEXTO[reach]}. Di cómo te acercas.`,
        );
      }
    }
  }
  const cover = Boolean(
    board && activeTargets.some((target) => covered(board, pc.id, target.id)),
  );
  const resolvedTargets = activeTargets.map((target) => target.id);
  const pending: PendingRoll = {
    type: 'roll',
    id: g.newId(),
    characterId: pc.id,
    kind: 'attack',
    trait: option.trait,
    difficulty: null,
    why: extra.why ?? `Ataque con ${option.name}`,
    adv: sources(extra.adv),
    dis: [...sources(extra.dis), ...(cover ? ['Cobertura'] : [])],
    mods: (extra.mods ?? []).map((part) => ({ ...part })),
    weaponId: option.id,
    action: extra.action ?? null,
    scale: extra.scale ?? 1,
    targets: resolvedTargets,
    suggested: [...(extra.suggested ?? [])],
    helpers: [],
    stakes: extra.stakes ?? null,
    threat: null,
    callId: extra.callId ?? null,
  };
  push(g, pending);
  const names = resolvedTargets.map((id) => {
    try {
      return resolveWho(g, id).name;
    } catch {
      return id;
    }
  });
  const targetList = joinNames(names);
  const lines = [`${pc.name} ataca con ${option.name} a ${targetList}`];
  return opResult(lines, joinSentences([lines[0], `${pc.name} ataca con ${option.name} (${TRAIT_LABEL[option.trait]}) a ${targetList}`]));
}

function currentRollPending(g: Game): PendingRoll {
  const pending = g.c.turn.pending;
  if (!pending || pending.type !== 'roll') throw new RuleError('No hay una tirada pendiente.');
  return pending;
}

export function help(g: Game, characterId: string): OpResult {
  const helper = resolveWho(g, characterId);
  if (!isCharacter(helper)) throw new RuleError('Solo los personajes pueden ayudar.');
  pruneInvalidPending(g);
  const pending = currentRollPending(g);
  const target = g.pcs.get(pending.characterId);
  if (!target) throw new RuleError('El personaje de la tirada no existe.');
  if (pending.kind === 'reaction') throw new RuleError('No se puede ayudar en una tirada de reacción.');
  if (helper.id === target.id) throw new RuleError('No puedes ayudarte a ti mismo.');
  if (pending.helpers.includes(helper.id)) throw new RuleError(`${helper.name} ya está ayudando.`);
  if (helper.hope < 1) throw new RuleError(`${helper.name} no tiene Esperanza para ayudar.`);
  const lines = [...spendHope(g, helper, 1, 'ayudar')];
  pending.helpers.push(helper.id);
  lines.push(`${target.name} recibe la ayuda de ${helper.name}`);
  return opResult(lines, joinSentences([...lines, 'Suma un d6 de ventaja']));
}

export function unroll(g: Game): OpResult {
  const before = g.c.turn.pending;
  const removed = pruneInvalidPending(g);
  if ((before !== null && removed.includes(before)) || (!g.c.turn.pending && removed.length > 0)) {
    const lines = ['Se omite la espera de quien ya no puede actuar'];
    return opResult(lines, joinSentences(lines));
  }
  const pending = currentRollPending(g);
  if (pending.callId !== null) throw new RuleError('No puedes cancelar una tirada pedida por el DJ.');
  const pc = g.pcs.get(pending.characterId);
  removePending(g, pending);
  const lines = [`${pc?.name ?? 'El personaje'} cancela la tirada`];
  return opResult(lines, joinSentences(lines));
}

export interface ResolveChoices {
  experiences?: string[];
  adv?: string | string[] | number;
  dis?: string | string[] | number;
  scale?: number;
  with?: string;
}

function applyThreat(
  g: Game,
  pc: Character,
  pending: PendingRoll,
  threat: Threat,
  lines: string[],
  outcome: DualityOutcome,
): void {
  if (pending.kind === 'reaction' && outcome === 'crit') {
    lines.push(`${pc.name} critica la reacción y anula todos los efectos`);
    return;
  }
  const succeeded =
    outcome === 'crit' ||
    outcome === 'successHope' ||
    outcome === 'successFear' ||
    outcome === 'success';
  if (succeeded) {
    if (threat.onSave === 'none') return;
    if (!threat.damage) return;
    const factor = threat.onSave === 'half' ? 0.5 : 1;
    const amount = Math.ceil(threat.damage.amount * factor);
    lines.push(...hitCharacter(g, pc.id, { amount, types: threat.damage.types, direct: threat.damage.direct }, threat.from, pending.callId));
    return;
  }
  if (threat.damage) {
    lines.push(...hitCharacter(g, pc.id, threat.damage, threat.from, pending.callId));
  }
  for (const condition of threat.conditions ?? []) {
    if (!pc.conditions.some((entry) => entry.id === condition.id)) {
      pc.conditions.push({ ...condition });
      lines.push(`${pc.name} queda ${condition.name}`);
    }
  }
  for (const effect of threat.marks ?? []) {
    lines.push(...mark(g, pc, effect.res, effect.amount, threat.from));
  }
  for (const active of threat.effects ?? []) {
    const copy = {
      ...active,
      changes: active.changes.map((change) => ({ ...change })),
      when: active.when.map((condition) => ({ ...condition })),
      vars: { ...active.vars },
    };
    const index = pc.effects.findIndex((entry) => entry.id === copy.id);
    if (index >= 0) pc.effects[index] = copy;
    else pc.effects.push(copy);
    lines.push(`${pc.name} queda bajo ${copy.name}`);
  }
}

function hitForTarget(
  total: number,
  outcome: DualityOutcome | null,
  difficulty: number | null,
): boolean {
  if (outcome === 'crit') return true;
  if (difficulty !== null) return total >= difficulty;
  return outcome === 'successHope' || outcome === 'successFear' || outcome === 'success';
}

function targetDifficulty(g: Game, targetId: string): number | null {
  const adversary = g.c.scene.adversaries.find((entry) => entry.id === targetId);
  if (adversary) return adversaryDifficulty(g, adversary);
  return null;
}

function defaultDifficulty(g: Game): number {
  const envId = g.c.scene.environmentId;
  if (envId) {
    const env = g.ix.environment(envId);
    if (env && env.difficulty !== null && env.difficulty !== undefined) return env.difficulty;
  }
  let maxLevel = 1;
  for (const pc of g.pcs.values()) maxLevel = Math.max(maxLevel, pc.level);
  const tier = tierOf(maxLevel);
  return tier === 4 ? 20 : tier === 3 ? 17 : tier === 2 ? 14 : 11;
}

function targetName(g: Game, targetId: string): string {
  const adversary = g.c.scene.adversaries.find((entry) => entry.id === targetId);
  if (adversary) return adversary.name;
  return g.pcs.get(targetId)?.name ?? targetId;
}

function targetHasCondition(g: Game, targetIds: string[], conditionId: string): boolean {
  for (const id of targetIds) {
    const adversary = g.c.scene.adversaries.find((entry) => entry.id === id);
    if (adversary?.conditions.some((condition) => condition.id === conditionId)) return true;
    const pc = g.pcs.get(id);
    if (pc?.conditions.some((condition) => condition.id === conditionId)) return true;
  }
  return false;
}

function combinedDamageFormula(base: string, bonuses: Bonuses): string {
  if (bonuses.damage.length === 0) return base;
  return bonuses.damage.reduce((formula, entry) => `${formula} + (${entry.formula})`, base);
}

function rollAllyAttackDamage(
  g: Game,
  ally: Character,
  allySheet: Sheet,
  attack: AttackOption,
  bonuses: Bonuses,
  scale: number,
  crit: boolean,
): DamageRoll {
  const formula = combinedDamageFormula(attack.damage, bonuses);
  const vars = { ...varsOf(ally, allySheet), prof: allySheet.prof + bonuses.prof, scale };
  return rollDamage(formula, vars, { crit, types: attack.types }, g.rng);
}

export function resolveRoll(
  g: Game,
  characterId: string,
  choices: ResolveChoices = {},
): OpResult {
  const rawId = characterId;
  const removed = pruneInvalidPending(g);
  const removedOwn = removed.some(
    (pending) => 'characterId' in pending && pending.characterId === rawId,
  );
  let pc: Character | undefined;
  try {
    const who = resolveWho(g, characterId);
    if (!isCharacter(who)) throw new RuleError('Solo los personajes resuelven tiradas.');
    pc = who;
  } catch (error) {
    if (removedOwn) {
      const lines = ['Se omite la tirada de quien ya no puede actuar'];
      return opResult(lines, joinSentences(lines));
    }
    throw error;
  }
  if (pc.status !== 'alive') {
    if (removedOwn) {
      const lines = [`Se omite la tirada de ${pc.name}`];
      return opResult(lines, joinSentences(lines));
    }
    throw new RuleError(`${pc.name} no puede tirar ahora mismo.`);
  }
  const pending = currentRollPending(g);
  if (pending.characterId !== pc.id) throw new RuleError('La tirada pendiente no es de ese personaje.');

  const sheet = sheetOf(pc, g.ix);
  let ally: Character | undefined;
  let allySheet: Sheet | undefined;
  let allyCost = 0;
  if (choices.with) {
    if (pending.kind === 'reaction') {
      throw new RuleError('No se puede usar Tirada en Equipo en una reacción.');
    }
    const found = resolveWho(g, choices.with);
    if (!isCharacter(found)) throw new RuleError('Solo los personajes pueden actuar en equipo.');
    if (found.id === pc.id) throw new RuleError('No puedes usar Tirada en Equipo contigo mismo.');
    if (found.status !== 'alive') {
      if (found.status === 'down') {
        throw new RuleError(`${found.name} está caído; no puede actuar en equipo.`);
      }
      if (found.status === 'dead') {
        throw new RuleError(`${found.name} está muerto; no puede actuar en equipo.`);
      }
      throw new RuleError(`${found.name} se retiró; no puede actuar en equipo.`);
    }
    ally = found;
    allySheet = sheetOf(ally, g.ix);
    const tagSheet = sheet.tag ?? { max: 1, allyCost: 3 };
    if ((pc.used?.tag ?? 0) >= tagSheet.max) {
      throw new RuleError(`${pc.name} ya usó su Tirada en Equipo esta sesión.`);
    }
    allyCost = Math.max(0, Math.trunc(allySheet.tag?.allyCost ?? 3));
  }
  const baseVars: Vars = { ...varsOf(pc, sheet), scale: pending.scale, stacks: 1 };
  const experiences = (choices.experiences ?? []).map((query) => {
    const key = normalizeKey(query);
    const found = pc.experiences.find(
      (experience) =>
        experience.id === query ||
        normalizeKey(experience.name) === key ||
        normalizeKey(experience.name).startsWith(key),
    );
    if (!found) throw new RuleError(`El personaje no tiene la Experiencia "${query}".`);
    return found;
  });
  const uniqueExperiences = [...new Map(experiences.map((experience) => [experience.id, experience])).values()];
  if (ally) {
    const needed = uniqueExperiences.length + allyCost;
    if (pc.hope < needed) {
      const detail =
        uniqueExperiences.length > 0
          ? `necesita ${allyCost} por la pareja y ${uniqueExperiences.length} por Experiencias`
          : `necesita ${allyCost} por la pareja`;
      throw new RuleError(
        `${pc.name} no tiene suficiente Esperanza para la Tirada en Equipo con ${ally.name}: ${detail}.`,
      );
    }
  } else if (pc.hope < uniqueExperiences.length) {
    throw new RuleError(`${pc.name} no tiene suficiente Esperanza para esas Experiencias.`);
  }

  const actionResult = pending.action
    ? g.ix.action(pending.action.sourceId, pending.action.actionId)
    : undefined;
  const attackOption = pending.weaponId
    ? sheet.attacks.find((entry) => entry.id === pending.weaponId)
    : undefined;
  let damageTypes: DamageType[] = ['physical'];
  if (attackOption) damageTypes = [...attackOption.types];
  else if (actionResult?.action.damage) damageTypes = [...actionResult.action.damage.types];
  const trait = attackOption?.trait ?? pending.trait;
  const bonuses = bonusesFor(sheet, pc, g.ix, {
    kind: pending.kind,
    trait,
    weaponId: pending.weaponId,
    types: damageTypes,
  });
  let allyAttack: AttackOption | undefined;
  let allyTrait: Trait = trait;
  let allyBonuses: Bonuses | null = null;
  if (ally && allySheet) {
    if (pending.kind === 'attack') {
      allyAttack =
        allySheet.attacks.find((entry) => entry.slot === 'primary') ??
        allySheet.attacks.find((entry) => entry.slot === 'unarmed' || entry.slot === 'form');
      allyTrait = allyAttack?.trait ?? highestTrait(allySheet.traits);
    } else {
      allyTrait = pending.trait;
    }
    const allyTypes = allyAttack ? allyAttack.types : damageTypes;
    allyBonuses = bonusesFor(allySheet, ally, g.ix, {
      kind: pending.kind,
      trait: allyTrait,
      weaponId: allyAttack?.id ?? null,
      types: allyTypes,
    });
  }

  const isReaction = pending.kind === 'reaction';
  const targetIds = isReaction ? [] : pending.targets;
  const ownAdv =
    pending.adv.length +
    (typeof choices.adv === 'number' ? Math.max(0, Math.trunc(choices.adv)) : sources(choices.adv).length) +
    (targetHasCondition(g, targetIds, 'vulnerable') ? 1 : 0);
  const ownDis =
    pending.dis.length +
    (typeof choices.dis === 'number' ? Math.max(0, Math.trunc(choices.dis)) : sources(choices.dis).length) +
    (targetHasCondition(g, targetIds, 'hidden') ? 1 : 0);

  if (pending.group && pending.kind !== 'reaction') {
    const aliveNames = new Set(
      [...g.pcs.values()].filter((entry) => entry.status === 'alive').map((entry) => entry.name),
    );
    pending.mods = pending.mods.filter((part) => {
      const match = /^(.*) (ayuda|estorba)$/.exec(part.label);
      if (!match) return true;
      return aliveNames.has(match[1]!);
    });
  }
  if (ally) pc.used.tag = (pc.used?.tag ?? 0) + 1;

  const mods: Part[] = [];
  mods.push({
    label: attackOption ? TRAIT_LABEL[trait] : TRAIT_LABEL[pending.trait],
    value: attackOption ? attackOption.bonus : sheet.traits[pending.trait],
  });
  mods.push(...pending.mods.map((part) => ({ ...part })));
  for (const experience of uniqueExperiences) {
    mods.push({ label: experience.name, value: experience.value });
  }
  mods.push(...bonuses.mods.map((part) => ({ ...part })));

  const difficulties = targetIds.map((id) => targetDifficulty(g, id));
  const primaryDifficulty =
    pending.difficulty ?? difficulties[0] ?? defaultDifficulty(g);

  let roll = rollDuality(
    {
      mods,
      adv: ownAdv,
      dis: ownDis,
      helpDice: pending.helpers.map(() => 6),
      difficulty: primaryDifficulty,
      hopeDie: sheet.hopeDie,
      fearDie: sheet.fearDie,
      kind: pending.kind,
    },
    g.rng,
  );
  roll = mergeBonusDice(roll, bonuses, baseVars, primaryDifficulty, g.rng);
  const ownSettled = settleOutcome(roll, primaryDifficulty);
  roll = ownSettled.roll;
  let outcome = ownSettled.outcome;
  let winnerSheet: Sheet = sheet;
  let partnerRoll: DualityResult | null = null;
  let tagUsed: 'own' | 'partner' = 'own';
  if (ally && allySheet && allyBonuses) {
    const partnerMods: Part[] = [
      {
        label: allyAttack ? TRAIT_LABEL[allyTrait] : TRAIT_LABEL[pending.trait],
        value: allyAttack ? allyAttack.bonus : allySheet.traits[pending.trait],
      },
      ...allyBonuses.mods.map((part) => ({ ...part })),
    ];
    const partnerAdv =
      pending.adv.length + (targetHasCondition(g, targetIds, 'vulnerable') ? 1 : 0);
    const partnerDis =
      pending.dis.length + (targetHasCondition(g, targetIds, 'hidden') ? 1 : 0);
    let partner = rollDuality(
      {
        mods: partnerMods,
        adv: partnerAdv,
        dis: partnerDis,
        helpDice: [],
        difficulty: primaryDifficulty,
        hopeDie: allySheet.hopeDie,
        fearDie: allySheet.fearDie,
        kind: pending.kind,
      },
      g.rng,
    );
    const partnerVars: Vars = { ...varsOf(ally, allySheet), scale: pending.scale, stacks: 1 };
    partner = mergeBonusDice(partner, allyBonuses, partnerVars, primaryDifficulty, g.rng);
    const partnerSettled = settleOutcome(partner, primaryDifficulty);
    partnerRoll = partnerSettled.roll;
    if (betterRoll(roll, outcome, partnerRoll, partnerSettled.outcome) === 'partner') {
      roll = partnerRoll;
      outcome = partnerSettled.outcome;
      winnerSheet = allySheet;
      tagUsed = 'partner';
    }
  }

  const succeeded =
    outcome === 'crit' ||
    outcome === 'successHope' ||
    outcome === 'successFear' ||
    outcome === 'success';

  if (
    pending.group &&
    pending.kind === 'reaction' &&
    pending.characterId !== pending.group.leaderId
  ) {
    const group = pending.group;
    const leaderPending = [g.c.turn.pending, ...g.c.turn.queue].find(
      (entry): entry is PendingRoll =>
        entry?.type === 'roll' &&
        entry.group?.id === group.id &&
        entry.characterId === group.leaderId,
    );
    if (leaderPending) {
      leaderPending.mods.push({
        label: `${pc.name} ${succeeded ? 'ayuda' : 'estorba'}`,
        value: succeeded ? 1 : -1,
      });
    }
  }

  const lines: string[] = [];
  if (ally) lines.push(`${pc.name} y ${ally.name} actúan en equipo`);
  if (uniqueExperiences.length > 0) {
    lines.push(...spendHope(g, pc, uniqueExperiences.length, 'Experiencias'));
  }
  if (ally && allyCost > 0) {
    lines.push(...spendHope(g, pc, allyCost, 'Tirada en Equipo'));
  }

  if (pending.kind !== 'reaction') {
    if (ally) {
      if (outcome === 'crit') {
        lines.push(...gainHope(g, pc, 1, 'crítico'));
        lines.push(...clear(g, pc, 'stress', 1, 'crítico'));
        lines.push(...gainHope(g, ally, 1, 'crítico'));
        lines.push(...clear(g, ally, 'stress', 1, 'crítico'));
      } else if (outcome === 'successHope' || outcome === 'failHope') {
        lines.push(...gainHope(g, pc, 1, outcomeName(outcome)));
        lines.push(...gainHope(g, ally, 1, outcomeName(outcome)));
      } else if (outcome === 'successFear' || outcome === 'failFear') {
        lines.push(...gainFear(g, 2, outcomeName(outcome)));
      }
    } else if (outcome === 'crit') {
      lines.push(...gainHope(g, pc, 1, 'crítico'));
      lines.push(...clear(g, pc, 'stress', 1, 'crítico'));
    } else if (outcome === 'successHope' || outcome === 'failHope') {
      lines.push(...gainHope(g, pc, 1, outcomeName(outcome)));
    } else if (outcome === 'successFear' || outcome === 'failFear') {
      lines.push(...gainFear(g, 1, outcomeName(outcome)));
    }
  } else if (outcome === 'crit') {
    lines.push(`${pc.name} obtiene un crítico en la reacción`);
  }

  let countdownGuide = '';
  if (pending.kind !== 'reaction') {
    for (let index = 0; index < g.c.countdowns.length; index++) {
      const cd = g.c.countdowns[index]!;
      const ticks = tickFor(cd.kind, outcome);
      if (ticks <= 0) continue;
      const advanced = advance(cd, ticks);
      g.c.countdowns[index] = advanced.cd;
      if (advanced.fired) {
        if (!cd.secret) lines.push(`La cuenta regresiva ${cd.name} llega a 0`);
        countdownGuide += ` ${cd.name} se cumple: ${cd.effect}.`;
      }
    }
  }

  if (pending.kind !== 'reaction') {
    const nextSpot = spotlightAfter(outcome);
    if (nextSpot === 'gm') {
      g.c.turn.spotlight = 'gm';
      g.c.turn.freeMoves = 1;
      g.c.turn.activated = [];
    } else {
      g.c.turn.spotlight = 'players';
    }
  }

  const hitTargets: { id: string; name: string; hit: boolean }[] = isReaction
    ? []
    : targetIds.map((id, index) => ({
        id,
        name: targetName(g, id),
        hit: hitForTarget(roll.total, outcome, difficulties[index] ?? primaryDifficulty),
      }));
  let damage: DamageRoll | null = null;

  const isAttack = pending.kind === 'attack' || Boolean(actionResult?.action.damage);
  if (isAttack) {
    for (const id of targetIds) {
      const adversary = g.c.scene.adversaries.find((entry) => entry.id === id);
      if (adversary) adversary.known = true;
    }
    if (pc.conditions.some((condition) => condition.id === 'hidden')) {
      pc.conditions = pc.conditions.filter((condition) => condition.id !== 'hidden');
      lines.push(`${pc.name} deja de estar Oculto`);
    }
  }

  const meleeRoll =
    !isReaction &&
    (pending.kind === 'attack' && attackOption
      ? attackOption.range === 'melee'
      : Boolean(actionResult?.action.roll) && actionResult?.action.range === 'melee');
  if (meleeRoll) {
    approachOnMeleeRoll(g, pc, targetIds, lines);
  }

  if (succeeded && pending.action && pending.kind !== 'reaction') {
    let preRolled: DamageRoll | null = null;
    if (actionResult?.action.damage) {
      const initTypes = actionResult.action.damage.types;
      const formula = combinedDamageFormula(actionResult.action.damage.formula, bonuses);
      const vars = { ...varsOf(pc, sheet), prof: sheet.prof + bonuses.prof, scale: pending.scale };
      preRolled = rollDamage(
        formula,
        vars,
        { crit: outcome === 'crit', types: initTypes },
        g.rng,
      );
      if (ally && allySheet && allyAttack && allyBonuses && pending.kind === 'attack') {
        const allyDamage = rollAllyAttackDamage(
          g,
          ally,
          allySheet,
          allyAttack,
          allyBonuses,
          pending.scale,
          outcome === 'crit',
        );
        preRolled = sumDamageRolls(preRolled, allyDamage, initTypes);
      }
      damage = preRolled;
    }
    const actionLines = applyActionSuccess(
      g,
      pc,
      pending.action,
      pending.scale,
      hitTargets.filter((target) => target.hit).map((target) => target.id),
      outcome === 'crit',
      preRolled,
      pending.weaponId,
    );
    lines.push(...actionLines);
  } else if (succeeded && attackOption && pending.kind === 'attack') {
    const formula = combinedDamageFormula(attackOption.damage, bonuses);
    const vars = { ...varsOf(pc, sheet), prof: sheet.prof + bonuses.prof, scale: pending.scale };
    damage = rollDamage(formula, vars, { crit: outcome === 'crit', types: attackOption.types }, g.rng);
    if (ally && allySheet && allyAttack && allyBonuses) {
      const allyDamage = rollAllyAttackDamage(
        g,
        ally,
        allySheet,
        allyAttack,
        allyBonuses,
        pending.scale,
        outcome === 'crit',
      );
      damage = sumDamageRolls(damage, allyDamage, attackOption.types);
    }
    for (const target of hitTargets) {
      if (!target.hit) continue;
      const actor = g.pcs.get(target.id);
      if (actor) {
        lines.push(...hitCharacter(g, actor.id, damage, pc.name, pending.callId));
      } else {
        const adversary = g.c.scene.adversaries.find((entry) => entry.id === target.id);
        if (adversary && !adversary.defeated) {
          lines.push(...hitAdversary(g, adversary.id, damage, pc.id, pending.weaponId));
        }
      }
    }
  }

  if (pending.threat) {
    applyThreat(g, pc, pending, pending.threat, lines, outcome);
  }

  if (g.c.scene.board && pending.kind !== 'reaction') {
    const token = g.c.scene.board.tokens.find((entry) => entry.id === pc.id);
    if (token) g.c.scene.board.from[pc.id] = { x: token.x, y: token.y };
  }

  const featureText = actionResult?.feature?.text ?? actionResult?.action.text ?? '';
  const tagData =
    ally && partnerRoll
      ? {
          characterId: ally.id,
          name: ally.name,
          hope: partnerRoll.hope,
          fear: partnerRoll.fear,
          total: partnerRoll.total,
          used: tagUsed,
        }
      : undefined;
  const rollData: RollData = {
    type: 'duality',
    characterId: pc.id,
    kind: pending.kind,
    trait: pending.trait,
    why: pending.why,
    hope: roll.hope,
    fear: roll.fear,
    hopeDie: winnerSheet.hopeDie,
    fearDie: winnerSheet.fearDie,
    extra: roll.extra,
    parts: roll.parts,
    total: roll.total,
    difficulty: primaryDifficulty,
    outcome,
    targets: isReaction ? [] : hitTargets,
    damage,
    ...(tagData ? { tag: tagData } : {}),
    lines: [...lines],
  };
  emit(g, {
    kind: 'roll',
    userId: pc.userId,
    characterId: pc.id,
    text: ally
      ? `${pc.name} y ${ally.name} actúan en equipo: ${outcomeName(outcome)} (${roll.total})`
      : `${pc.name}: ${outcomeName(outcome)} (${roll.total})`,
    data: rollData,
  });

  removePending(g, pending);
  let spotlightText = '';
  if (pending.kind !== 'reaction') {
    if (g.c.turn.spotlight === 'gm') {
      const move =
        outcome === 'failFear'
          ? 'movimiento fuerte'
          : outcome === 'successFear' || outcome === 'failHope'
            ? 'movimiento menor'
            : 'movimiento';
      spotlightText = `Te toca: ${move}; tienes ${g.c.turn.freeMoves} foco gratis y ${g.c.fear} de Miedo`;
    } else {
      spotlightText = 'El foco sigue con los jugadores';
    }
  }
  const stakesParts = pending.stakes
    ? [`Si lo lograba: ${pending.stakes.success}`, `Si fallaba: ${pending.stakes.failure}`]
    : [];
  const countdownText = countdownGuide.trim();
  const guideParts = [
    `${pc.name}: ${outcomeName(outcome)} (${roll.total}${primaryDifficulty !== null ? ` contra ${primaryDifficulty}` : ''})`,
    ...lines,
    ...stakesParts,
    countdownText,
    ...(pending.kind !== 'reaction' ? [spotlightText] : []),
  ];
  const featureTitle =
    actionResult?.feature?.name ?? actionResult?.action?.name ?? pending.why;
  const manualText =
    featureText && hasManualExtra(featureText)
      ? `\nPor resolver a mano: Texto de ${featureTitle}: ${sentence(featureText.trim())} Lo que ya salió arriba está aplicado; el resto decídelo tú.`
      : '';
  const guide = `${joinSentences(guideParts)}${manualText}`;
  return opResult(lines, guide);
}
