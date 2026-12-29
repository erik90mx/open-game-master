import type {
  ActionDef,
  ActionRef,
  ActiveEffect,
  AdversaryInstance,
  Character,
  EffectDef,
  Feature,
  InventoryItem,
  PendingRoll,
  Sheet,
  Trait,
  DamageRoll,
} from '../shared/types.ts';
import { TRAITS } from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { covered } from './board.ts';
import { rollDamage } from './damage.ts';
import { conditionLabel } from './conditions.ts';
import { RuleError } from './error.ts';
import { evalNumber, rollFormula } from './formula.ts';
import type { Vars } from './formula.ts';
import {
  event,
  isCharacter,
  joinNames,
  joinSentences,
  opResult,
  push,
  sentence,
  resolveWho,
  traitName,
} from './game.ts';
import type { Game, OpResult } from './game.ts';
import { gearChange } from './gear.ts';
import type { GearMove } from './gear.ts';
import { hitAdversary, hitCharacter } from './hits.ts';
import {
  addCondition,
  clear,
  gainFear,
  gainHope,
  gainTokens,
  mark,
  spendFear,
  spendHope,
  spendTokens,
  tokenCount,
  tokenNameOf,
  tokensOf,
} from './resources.ts';
import { sheetOf, varsOf } from './sheet.ts';
import { placeToHit } from './table-board.ts';

interface ActionInfo {
  sourceId: string;
  action: ActionDef;
  feature: Feature | null;
  effects: EffectDef[];
  inventoryItem?: InventoryItem;
  sourceName?: string;
}

function normalizeKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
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

function resolveActionInfo(
  g: Game,
  pc: Character,
  ref: ActionRef,
): ActionInfo | undefined {
  let sourceId = ref.sourceId;
  const direct = g.ix.action(sourceId, ref.actionId);
  if (direct) {
    const card = g.ix.card(sourceId);
    return {
      sourceId,
      action: direct.action,
      feature: direct.feature,
      effects: direct.effects,
      sourceName: card?.name ?? direct.feature?.name,
    };
  }
  const inventory = pc.items.find((item) => item.id === sourceId);
  if (inventory?.defId) {
    sourceId = inventory.defId;
    const found = g.ix.action(sourceId, ref.actionId);
    if (found) {
      return {
        sourceId,
        action: found.action,
        feature: found.feature,
        effects: found.effects,
        inventoryItem: inventory,
        sourceName: inventory.name,
      };
    }
  }
  return undefined;
}

function actionDisplayName(info: ActionInfo): string {
  if (info.inventoryItem) return info.inventoryItem.name;
  const feature = info.feature;
  const action = info.action;
  const thingName = feature?.name || info.sourceName || '';
  if (!thingName) return action.name;
  const actions = feature?.actions ?? [];
  if (actions.length > 1 && action.name && action.name !== thingName) {
    return `${action.name} (${thingName})`;
  }
  return thingName;
}

export function actionUseLine(characterName: string, actionName: string): string {
  return `${characterName} usa ${actionName}`;
}

export function actionUseLineFor(g: Game, characterId: string, ref: ActionRef): string | undefined {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) return undefined;
  const info = resolveActionInfo(g, pc, ref);
  if (!info) return undefined;
  return actionUseLine(pc.name, actionDisplayName(info));
}

function actionErrorName(info: ActionInfo): string {
  if (info.inventoryItem) return info.inventoryItem.name;
  return info.feature?.name ?? actionDisplayName(info);
}

function costTokenKey(info: ActionInfo, cost: { from?: string }): string {
  return cost.from ?? info.feature?.id ?? info.sourceId;
}

function usesRefreshHint(per: string | undefined): string {
  if (per === 'shortRest') return 'un descanso corto';
  if (per === 'longRest') return 'un descanso largo';
  if (per === 'session') return 'la próxima sesión';
  if (per === 'scene') return 'la próxima escena';
  return 'un descanso';
}

function actionCostValue(formula: string, vars: Vars): number {
  try {
    return Math.max(0, Math.trunc(evalNumber(formula || '0', vars)));
  } catch {
    return 0;
  }
}

function rollAmount(formula: string, vars: Vars, g: Game): number {
  try {
    return Math.max(0, Math.trunc(evalNumber(formula || '0', vars)));
  } catch {
    try {
      return Math.max(0, Math.trunc(rollFormula(formula || '0', vars, g.rng).total));
    } catch {
      return 0;
    }
  }
}

function validateAvailable(
  g: Game,
  pc: Character,
  sheet: Sheet,
  info: ActionInfo,
  scale: number,
  skipCosts = false,
): { vars: Vars; costValues: number[] } {
  if (pc.status !== 'alive') throw new RuleError(`${pc.name} no puede actuar ahora mismo.`);
  const { action, feature, sourceId } = info;

  if (feature && !sheet.features.some((entry) => entry.feature.id === feature.id)) {
    throw new RuleError(`${feature.name} no está disponible en tu hoja.`);
  }
  if (g.ix.card(sourceId)) {
    const card = g.ix.card(sourceId)!;
    if (!pc.cards.some((entry) => entry.id === sourceId && entry.loadout)) {
      throw new RuleError(`La carta ${card.name} no está en tu mano.`);
    }
    if (pc.beastformId && card.type === 'spell') {
      throw new RuleError(`No puedes usar ${card.name} en forma bestial.`);
    }
  }
  if (g.ix.weapon(sourceId)) {
    if (pc.beastformId) throw new RuleError('No puedes usar armas en forma bestial.');
    if (pc.equip.primary !== sourceId && pc.equip.secondary !== sourceId) {
      throw new RuleError('El arma no está equipada.');
    }
  }
  if (g.ix.armor(sourceId) && pc.equip.armor !== sourceId) {
    throw new RuleError('La armadura no está equipada.');
  }
  if (g.ix.item(sourceId)) {
    const owned = info.inventoryItem ?? pc.items.find((item) => item.defId === sourceId);
    if (!owned || owned.qty <= 0) throw new RuleError('No tienes ese objeto.');
  }

  const vars: Vars = { ...varsOf(pc, sheet), scale: scale ?? 1, stacks: 1 };
  const displayName = actionErrorName(info);
  if (!skipCosts && action.uses) {
    const max = actionCostValue(action.uses.max, vars);
    const used = pc.used[action.id] ?? 0;
    if (used >= max) {
      throw new RuleError(`${displayName}: ya lo usaste; vuelve con ${usesRefreshHint(action.uses.per)}`);
    }
  }
  const costValues: number[] = [];
  if (skipCosts) return { vars, costValues };
  for (const cost of action.costs ?? []) {
    const amount = actionCostValue(cost.amount, vars);
    costValues.push(amount);
    if (amount <= 0) continue;
    const res = cost.res;
    if (res === 'hope' && pc.hope < amount) {
      throw new RuleError(`No te alcanza la Esperanza para ${displayName}`);
    } else if (res === 'stress' && sheet.stressMax - pc.marks.stress < amount) {
      throw new RuleError(`No te alcanza el Estrés para ${displayName}`);
    } else if (res === 'armor' && sheet.armorMax - pc.marks.armor < amount) {
      throw new RuleError(`No te alcanza la armadura para ${displayName}`);
    } else if (res === 'hp' && sheet.hpMax - pc.marks.hp < amount) {
      throw new RuleError(`No te alcanzan los PV para ${displayName}`);
    } else if (res === 'fear' && g.c.fear < amount) {
      throw new RuleError(`No hay suficiente Miedo para ${displayName}`);
    } else if (res === 'token') {
      const key = costTokenKey(info, cost);
      if (tokensOf(pc, key, g.ix) < amount) {
        throw new RuleError(`No quedan fichas de ${tokenNameOf(g.ix, key, feature?.name ?? 'fichas')}`);
      }
    } else if (res === 'quantity') {
      const item = info.inventoryItem ?? pc.items.find((entry) => entry.defId === sourceId);
      if (!item || item.qty < amount) throw new RuleError(`No hay suficientes unidades de ${displayName}`);
    }
  }
  return { vars, costValues };
}

function payCosts(
  g: Game,
  pc: Character,
  info: ActionInfo,
  costValues: number[],
  lines: string[],
): void {
  const { action, feature, sourceId } = info;
  for (let index = 0; index < (action.costs ?? []).length; index++) {
    const cost = action.costs![index]!;
    const amount = costValues[index] ?? 0;
    if (amount <= 0) continue;
    if (cost.res === 'hope') lines.push(...spendHope(g, pc, amount, action.name));
    else if (cost.res === 'stress') lines.push(...mark(g, pc, 'stress', amount, action.name));
    else if (cost.res === 'armor') lines.push(...mark(g, pc, 'armor', amount, action.name));
    else if (cost.res === 'hp') lines.push(...mark(g, pc, 'hp', amount, action.name));
    else if (cost.res === 'fear') lines.push(...spendFear(g, amount, action.name));
    else if (cost.res === 'token') {
      const key = costTokenKey(info, cost);
      lines.push(...spendTokens(g, pc, key, amount, { feature, name: tokenNameOf(g.ix, key, feature?.name ?? 'fichas') }));
    } else if (cost.res === 'quantity') {
      const item = info.inventoryItem ?? pc.items.find((entry) => entry.defId === sourceId);
      if (item) {
        item.qty -= amount;
        lines.push(`${pc.name} gasta ${amount} ${item.name}`);
        if (item.qty <= 0) pc.items = pc.items.filter((entry) => entry !== item);
      }
    }
  }
  if (action.uses) {
    pc.used[action.id] = (pc.used[action.id] ?? 0) + 1;
  }
}

function normalizeTargets(
  g: Game,
  actor: Character,
  action: ActionDef,
  targets: string[] | undefined,
): (Character | AdversaryInstance)[] {
  const names = targets ?? [];
  if (names.length === 0) {
    return action.target === 'self' || action.target === undefined ? [actor] : [];
  }
  const used = new Set<string>();
  return names.map((name) => {
    if (name === actor.id || normalizeKey(name) === normalizeKey(actor.name)) {
      used.add(actor.id);
      return actor;
    }
    const found = resolveWho(g, name, { actorId: actor.id, exclude: used });
    used.add(found.id);
    return found;
  });
}

function resourceKeyFor(name: string): 'hp' | 'stress' | 'armor' | 'hope' | 'fear' | 'token' | 'other' {
  const key = normalizeKey(name);
  if (key === 'hp' || key === 'pv') return 'hp';
  if (key === 'stress' || key === 'estres') return 'stress';
  if (key === 'armor' || key === 'armadura') return 'armor';
  if (key === 'hope' || key === 'esperanza') return 'hope';
  if (key === 'fear' || key === 'miedo') return 'fear';
  if (key === 'token' || key === 'ficha' || key === 'fichas') return 'token';
  return 'other';
}

function applyActionResources(
  g: Game,
  actor: Character,
  action: ActionDef,
  info: ActionInfo,
  scale: number,
  targets: (Character | AdversaryInstance)[],
  lines: string[],
): void {
  if (!action.resources || action.resources.length === 0) return;
  const actorSheet = sheetOf(actor, g.ix);
  const vars: Vars = { ...varsOf(actor, actorSheet), scale: scale ?? 1 };
  const recipients = targets.length > 0 ? targets : [actor];
  for (const resource of action.resources) {
    let amount = rollAmount(resource.formula, vars, g);
    const res = resourceKeyFor(resource.res);
    if (res === 'other') continue;
    if (resource.full && res !== 'token') amount = 999;
    for (const target of recipients) {
      if (resource.mode === 'mark') {
        if (res === 'token') {
          const key = info.feature?.id ?? info.sourceId;
          const current = tokenCount(g, target, key, info.feature);
          const spend = Math.min(current, amount);
          if (spend > 0) {
            if (isCharacter(target)) lines.push(...spendTokens(g, target, key, spend, { feature: info.feature }));
            else {
              target.tokens[key] = current - spend;
              lines.push(`${target.name} gasta ${spend} ficha${spend === 1 ? '' : 's'}`);
            }
          }
        } else if (res === 'hope') {
          if (isCharacter(target)) lines.push(...mark(g, target, 'hope', amount, action.name));
        } else if (res === 'fear') {
          lines.push(...spendFear(g, amount, action.name));
        } else {
          lines.push(...mark(g, target, res, amount, action.name));
        }
      } else {
        if (res === 'token') {
          const key = info.feature?.id ?? info.sourceId;
          lines.push(...gainTokens(g, target, key, amount, { full: Boolean(resource.full), feature: info.feature }));
        } else if (res === 'hope') {
          if (isCharacter(target)) lines.push(...gainHope(g, target, amount, action.name));
        } else if (res === 'fear') {
          lines.push(...gainFear(g, amount, action.name));
        } else {
          lines.push(...clear(g, target, res, amount, action.name));
        }
      }
    }
  }
}

function applyEffectsToTargets(
  g: Game,
  actor: Character,
  action: ActionDef,
  info: ActionInfo,
  scale: number,
  targets: (Character | AdversaryInstance)[],
  lines: string[],
): void {
  const effects = info.effects ?? [];
  if (effects.length === 0) return;
  const actorSheet = sheetOf(actor, g.ix);
  const baseVars = { ...varsOf(actor, actorSheet), scale: scale ?? 1 };
  const recipients = targets.length > 0 ? targets : action.target === 'self' ? [actor] : [];
  for (const effect of effects) {
    for (const target of recipients) {
      const active: ActiveEffect = {
        id: effect.id,
        name: effect.name,
        text: effect.text ?? info.feature?.text ?? '',
        from: info.feature?.name ?? action.name,
        duration: effect.duration ?? 'scene',
        changes: effect.changes ?? [],
        armor: effect.armor,
        attack: effect.attack,
        when: effect.when ?? [],
        stacks: effect.stacks?.start ?? 1,
        vars: { ...baseVars },
      };
      const existing = target.effects.findIndex((entry) => entry.id === active.id);
      if (existing >= 0) target.effects[existing] = active;
      else target.effects.push(active);
      for (const status of effect.statuses ?? []) {
        if (!isCharacter(target) && target.defeated) continue;
        const label = conditionLabel(status);
        const shown = conditionLabel(status, isCharacter(target) ? target : undefined);
        if (addCondition(target, status, label, 'Hasta que se quite', active.from, active.duration === 'scene')) {
          lines.push(`${target.name} queda ${shown}`);
        }
      }
    }
  }
}

function applyActionDamage(
  g: Game,
  actor: Character,
  action: ActionDef,
  scale: number,
  targets: (Character | AdversaryInstance)[],
  lines: string[],
  crit = false,
): void {
  if (!action.damage) return;
  const sheet = sheetOf(actor, g.ix);
  const vars: Vars = { ...varsOf(actor, sheet), scale: scale ?? 1 };
  const damage = rollDamage(
    action.damage.formula,
    vars,
    { crit, types: action.damage.types },
    g.rng,
  );
  const recipients = targets.length > 0 ? targets : action.target === 'self' ? [actor] : [];
  for (const target of recipients) {
    if (isCharacter(target)) {
      lines.push(...hitCharacter(g, target, damage, actor.name, null, Boolean(action.damage.direct)));
    } else if (!target.defeated) {
      lines.push(...hitAdversary(g, target, damage, actor.id));
    }
  }
}

export function approachOnMeleeRoll(
  g: Game,
  pc: Character,
  targetIds: string[],
  lines: string[],
): void {
  if (g.c.scene.board) return;
  if (pc.conditions.some((condition) => condition.id === 'restrained')) return;
  const targets = g.c.scene.adversaries.filter((adversary) =>
    targetIds.includes(adversary.id),
  );
  if (targets.length === 0) return;
  if (targets.every((adversary) => adversary.engaged.includes(pc.id))) return;
  const targetSet = new Set(targetIds);
  for (const adversary of g.c.scene.adversaries) {
    if (targetSet.has(adversary.id)) {
      if (!adversary.engaged.includes(pc.id)) adversary.engaged.push(pc.id);
    } else {
      adversary.engaged = adversary.engaged.filter((id) => id !== pc.id);
    }
  }
  lines.push(`${pc.name} se acerca a ${joinNames(targets.map((adversary) => adversary.name))}`);
}

export function applyActionSuccess(
  g: Game,
  actorRef: string | Character,
  ref: ActionRef,
  scale: number,
  targetIds: string[],
  crit = false,
  preRolledDamage?: DamageRoll | null,
  weaponId?: string | null,
): string[] {
  const actor = resolveWho(g, actorRef);
  if (!isCharacter(actor)) throw new RuleError('Solo los personajes usan acciones.');
  const info = resolveActionInfo(g, actor, ref);
  if (!info) return [];
  const used = new Set<string>();
  const targets = targetIds
    .map((id) => {
      const found = resolveWho(g, id, { actorId: actor.id, exclude: used });
      used.add(found.id);
      return found;
    })
    .filter((target) => !(isCharacter(target) && target.status !== 'alive'));
  const lines: string[] = [];
  if (info.action.damage) {
    let damage = preRolledDamage ?? null;
    if (!damage) {
      const sheet = sheetOf(actor, g.ix);
      const vars: Vars = { ...varsOf(actor, sheet), scale: scale ?? 1 };
      damage = rollDamage(
        info.action.damage.formula,
        vars,
        { crit, types: info.action.damage.types },
        g.rng,
      );
    }
    for (const target of targets) {
      if (isCharacter(target)) {
        lines.push(...hitCharacter(g, target, damage, actor.name, null, Boolean(info.action.damage.direct)));
      } else if (!target.defeated) {
        lines.push(...hitAdversary(g, target, damage, actor.id, weaponId));
      }
    }
  }
  applyActionResources(g, actor, info.action, info, scale, targets, lines);
  applyEffectsToTargets(g, actor, info.action, info, scale, targets, lines);
  return lines;
}

function findBeastform(g: Game, text: string): { id: string; name: string } | undefined {
  const query = normalizeKey(text);
  const forms = g.ix.pack.beastforms ?? [];
  return (
    forms.find((form) => form.id === text || normalizeKey(form.id) === query) ??
    forms.find(
      (form) =>
        normalizeKey(form.name) === query ||
        normalizeKey(form.nameEn) === query,
    ) ??
    forms.find(
      (form) =>
        normalizeKey(form.name).startsWith(query) ||
        normalizeKey(form.nameEn).startsWith(query),
    )
  );
}

export function useAction(
  g: Game,
  characterId: string,
  ref: ActionRef,
  options: { targets?: string[]; scale?: number } = {},
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes usan acciones.');
  const info = resolveActionInfo(g, pc, ref);
  if (!info) throw new RuleError(`No se encontró la acción ${ref.actionId} en ${ref.sourceId}.`);
  const scale = options.scale ?? 1;
  const sheet = sheetOf(pc, g.ix);
  const targetNames = options.targets ?? [];
  const action = info.action;
  const displayName = actionDisplayName(info);
  const isBeastformExit =
    action.kind === 'beastform' &&
    pc.beastformId !== null &&
    (!targetNames[0] || /salir|drop|dejar|actual/i.test(targetNames[0]));
  const { costValues } = validateAvailable(g, pc, sheet, info, scale, isBeastformExit);
  const rawTargets = action.kind === 'beastform' ? [] : normalizeTargets(g, pc, action, targetNames);
  const downTargets = rawTargets.filter(
    (target): target is Character => isCharacter(target) && target.status !== 'alive',
  );
  const targets = rawTargets.filter(
    (target) => !(isCharacter(target) && target.status !== 'alive'),
  );
  if (rawTargets.length > 0 && targets.length === 0 && downTargets.length > 0) {
    throw new RuleError(`${downTargets[0]!.name} está caído; elige otro objetivo.`);
  }
  const board = g.c.scene.board ?? null;
  const actionRange =
    action.range !== undefined && action.range !== 'self' ? action.range : undefined;
  let actionCover = false;
  if (board && actionRange) {
    const boardTargets = targets.filter((target) => !isCharacter(target));
    if (boardTargets.length > 0) {
      placeToHit(g, pc, boardTargets.map((target) => target.id), actionRange, {
        still: pc.conditions.some((condition) => condition.id === 'restrained'),
        label: displayName,
      });
      actionCover = boardTargets.some((target) => covered(board, pc.id, target.id));
    }
  }
  const lines: string[] = [];
  if (!isBeastformExit) payCosts(g, pc, info, costValues, lines);
  const useLine = actionUseLine(pc.name, displayName);

  if (action.kind === 'beastform') {
    lines.unshift(useLine);
    const requested = targetNames[0];
    if (pc.beastformId && (!requested || /salir|drop|dejar|actual/i.test(requested))) {
      const previous = g.ix.beastform(pc.beastformId);
      pc.beastformId = null;
      lines.push(`${pc.name} sale de la forma bestial${previous ? ` (${previous.name})` : ''}`);
    } else {
      if (!requested) throw new RuleError('Indica la forma bestial que quieres tomar.');
      const form = findBeastform(g, requested);
      if (!form) throw new RuleError(`No se encontró la forma bestial "${requested}".`);
      pc.beastformId = form.id;
      lines.push(`${pc.name} toma la forma de ${form.name}`);
    }
    event(g, 'effect', lines);
    return opResult(lines, joinSentences(lines));
  }

  if (action.roll) {
    const rollType = action.roll.type;
    const kind: PendingRoll['kind'] =
      action.form === 'reaction'
        ? 'reaction'
        : rollType === 'attack'
          ? 'attack'
          : rollType === 'spellcast'
            ? 'spellcast'
            : 'action';
    let trait: Trait;
    if (action.roll.trait === 'highest') trait = highestTrait(sheet.traits);
    else if (action.roll.trait) trait = action.roll.trait;
    else if (kind === 'spellcast') trait = sheet.cast?.trait ?? highestTrait(sheet.traits);
    else trait = highestTrait(sheet.traits);
    const pending: PendingRoll = {
      type: 'roll',
      id: g.newId(),
      characterId: pc.id,
      kind,
      trait,
      difficulty: action.roll.difficulty ?? null,
      why: displayName,
      adv: action.roll.adv === 'advantage' ? [displayName] : [],
      dis: [
        ...(action.roll.adv === 'disadvantage' ? [displayName] : []),
        ...(actionCover ? ['Cobertura'] : []),
      ],
      mods: action.roll.bonus ? [{ label: displayName, value: action.roll.bonus }] : [],
      weaponId: null,
      action: { sourceId: info.sourceId, actionId: action.id },
      scale,
      targets: targets.map((target) => target.id),
      suggested: [],
      helpers: [],
      stakes: null,
      threat: null,
      callId: null,
    };
    push(g, pending);
    const text = info.feature?.text ?? action.text ?? '';
    const guide = `${joinSentences([useLine, `Debe tirar ${traitName(trait)}${pending.difficulty !== null ? ` contra ${pending.difficulty}` : ''}`])}${text ? `\n${sentence(text)}` : ''}`;
    return opResult(lines, guide);
  }

  if (action.kind === 'transform') {
    const requested = targetNames[0];
    if (requested) {
      const transform = (g.ix.pack.transformations ?? []).find(
        (entry) =>
          entry.id === requested ||
          normalizeKey(entry.name) === normalizeKey(requested) ||
          normalizeKey(entry.nameEn) === normalizeKey(requested),
      );
      if (transform) {
        pc.transformationId = transform.id;
        lines.push(`${pc.name} adopta la transformación ${transform.name}`);
      }
    }
  }

  lines.unshift(useLine);
  applyActionDamage(g, pc, action, scale, targets, lines);
  applyActionResources(g, pc, action, info, scale, targets, lines);
  applyEffectsToTargets(g, pc, action, info, scale, targets, lines);
  if (board && actionRange) {
    const token = board.tokens.find((entry) => entry.id === pc.id);
    if (token) board.from[pc.id] = { x: token.x, y: token.y };
  }
  if (info.inventoryItem && info.inventoryItem.qty <= 0) {
    pc.items = pc.items.filter((item) => item !== info.inventoryItem);
  }
  if (lines.length > 0) event(g, 'effect', lines);
  const text = info.feature?.text ?? action.text ?? '';
  return opResult(
    lines,
    `${joinSentences(lines)}${text ? `\n${sentence(text)}` : ''}`,
  );
}

export function toggle(g: Game, characterId: string, effectId: string): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes tienen efectos.');
  const sheet = sheetOf(pc, g.ix);
  let found: EffectDef | undefined;
  let ownerFeature: Feature | null = null;
  for (const feature of sheet.features) {
    const effect = feature.feature.effects.find((entry) => entry.id === effectId);
    if (effect) {
      found = effect;
      ownerFeature = feature.feature;
      break;
    }
  }
  if (!found) throw new RuleError(`No se encontró el efecto ${effectId}.`);
  const active = pc.toggles.includes(effectId);
  const lines: string[] = [];
  if (!active) {
    const vars: Vars = { ...varsOf(pc, sheet), scale: 1, stacks: 1 };
    const displayName = ownerFeature?.name ?? found.name;
    const costs = found.costs ?? [];
    const amounts: number[] = [];
    for (const cost of costs) {
      const amount = actionCostValue(cost.amount, vars);
      amounts.push(amount);
      if (amount <= 0) continue;
      if (cost.res === 'hope' && pc.hope < amount) {
        throw new RuleError(`No te alcanza la Esperanza para ${displayName}`);
      } else if (cost.res === 'stress' && sheet.stressMax - pc.marks.stress < amount) {
        throw new RuleError(`No te alcanza el Estrés para ${displayName}`);
      } else if (cost.res === 'armor' && sheet.armorMax - pc.marks.armor < amount) {
        throw new RuleError(`No te alcanza la armadura para ${displayName}`);
      } else if (cost.res === 'hp' && sheet.hpMax - pc.marks.hp < amount) {
        throw new RuleError(`No te alcanzan los PV para ${displayName}`);
      } else if (cost.res === 'fear' && g.c.fear < amount) {
        throw new RuleError(`No hay suficiente Miedo para ${displayName}`);
      } else if (cost.res === 'token') {
        const key = cost.from ?? ownerFeature?.id ?? '';
        const current = key ? tokensOf(pc, key, g.ix) : 0;
        if (current < amount) {
          throw new RuleError(`No quedan fichas de ${tokenNameOf(g.ix, key, ownerFeature?.name ?? 'fichas')}`);
        }
      }
    }
    for (let index = 0; index < costs.length; index++) {
      const cost = costs[index]!;
      const amount = amounts[index] ?? 0;
      if (amount <= 0) continue;
      if (cost.res === 'hope') lines.push(...spendHope(g, pc, amount, displayName));
      else if (cost.res === 'stress') lines.push(...mark(g, pc, 'stress', amount, displayName));
      else if (cost.res === 'armor') lines.push(...mark(g, pc, 'armor', amount, displayName));
      else if (cost.res === 'hp') lines.push(...mark(g, pc, 'hp', amount, displayName));
      else if (cost.res === 'fear') lines.push(...spendFear(g, amount, displayName));
      else if (cost.res === 'token') {
        const key = cost.from ?? ownerFeature?.id ?? '';
        if (key) lines.push(...spendTokens(g, pc, key, amount, { feature: ownerFeature, name: tokenNameOf(g.ix, key, ownerFeature?.name ?? 'fichas') }));
      }
    }
    if (effectId.toLowerCase().startsWith('stance')) {
      pc.toggles = pc.toggles.filter(
        (id) => !(id.toLowerCase().startsWith('stance') && id !== effectId),
      );
    }
    pc.toggles.push(effectId);
    lines.unshift(`${pc.name} activa ${found.name}`);
  } else {
    pc.toggles = pc.toggles.filter((id) => id !== effectId);
    lines.push(`${pc.name} desactiva ${found.name}`);
  }
  event(g, 'effect', lines);
  return opResult(lines, joinSentences(lines));
}

export function swapCard(
  g: Game,
  characterId: string,
  inId: string,
  outId: string | null,
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes cambian cartas.');
  const sheet = sheetOf(pc, g.ix);
  const inEntry = pc.cards.find((card) => card.id === inId);
  if (!inEntry) throw new RuleError('La carta que quieres poner en mano no está en tu colección.');
  const inCard = g.ix.card(inId);
  if (!inCard) throw new RuleError('La carta no existe en el contenido.');
  if (outId !== null && outId === inId) throw new RuleError('No puedes cambiar una carta por sí misma.');
  const hand = pc.cards.filter((card) => card.loadout);
  if (inEntry.loadout && outId === null) throw new RuleError(`${inCard.name} ya está en tu mano.`);
  let outCard: ReturnType<ContentIndex['card']> | undefined;
  if (outId !== null) {
    const outEntry = pc.cards.find((card) => card.id === outId);
    if (!outEntry || !outEntry.loadout) throw new RuleError('La carta que quieres guardar no está en tu mano.');
    outCard = g.ix.card(outId);
  }
  if (!inEntry.loadout && hand.length >= sheet.loadoutMax && outId === null) {
    throw new RuleError(`Tu mano está llena (${sheet.loadoutMax} cartas); indica qué carta guardar.`);
  }
  const costLines: string[] = [];
  if (g.c.scene.kind === 'combat') {
    const recall = Math.max(0, inCard.recall);
    if (sheet.stressMax - pc.marks.stress < recall) {
      throw new RuleError(`No tienes Estrés libre suficiente para cambiar a ${inCard.name}.`);
    }
    if (recall > 0) costLines.push(...mark(g, pc, 'stress', recall, inCard.name));
  }
  inEntry.loadout = true;
  if (outId !== null) {
    const outEntry = pc.cards.find((card) => card.id === outId);
    if (outEntry) outEntry.loadout = false;
  }
  const swapLine = outCard
    ? `${pc.name} pone ${inCard.name} en la mano y guarda ${outCard.name} en la bóveda`
    : `${pc.name} pone ${inCard.name} en la mano`;
  const lines = costLines.length > 0 ? [joinSentences([...costLines, swapLine]).replace(/\.$/, '')] : [swapLine];
  event(g, 'item', lines);
  return opResult(lines, joinSentences(lines));
}

export function moveGear(
  g: Game,
  characterId: string,
  key: string,
  move: GearMove,
): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes cambian equipo.');
  const sheet = sheetOf(pc, g.ix);
  const result = gearChange(pc, g.ix, key, move, {
    danger: g.c.scene.kind === 'combat',
    freeStress: sheet.stressMax - pc.marks.stress,
  });
  if (!result.ok) throw new RuleError(result.reason);
  pc.equip = result.equip;
  pc.items = result.items;
  const lines: string[] = [];
  if (result.stress > 0) {
    const stressLine = mark(g, pc, 'stress', 1, 'equipar').join(' ');
    lines.push(joinSentences([result.line, stressLine]).replace(/\.$/, ''));
  } else {
    lines.push(result.line);
  }
  const quiet = key.startsWith('item:') && (move === 'on' || move === 'off');
  if (!quiet) event(g, 'item', lines);
  return opResult(lines, joinSentences(lines));
}
