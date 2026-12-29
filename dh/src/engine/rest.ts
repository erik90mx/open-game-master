import type { ActiveEffect, Character, Feature, PendingRest, RestMove } from '../shared/types.ts';
import { advance } from './countdown.ts';
import { RuleError } from './error.ts';
import { evalNumber } from './formula.ts';
import {
  event,
  isCharacter,
  joinNames,
  joinSentences,
  opResult,
  push,
  removePending,
  resolveWho,
} from './game.ts';
import type { Game, OpResult } from './game.ts';
import { clampMarks, clear, gainFear, gainHope, removeCondition } from './resources.ts';
import { sheetOf, tierOf, varsOf } from './sheet.ts';

function normalizeRest(rest: string): 'short' | 'long' {
  const key = rest
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (key === 'short' || key === 'corto' || key === 'corta' || key === 'descanso corto') return 'short';
  if (key === 'long' || key === 'largo' || key === 'larga' || key === 'descanso largo') return 'long';
  throw new RuleError(`Tipo de descanso desconocido: ${rest}.`);
}

export function startRest(g: Game, restValue: string, callId: string | null = null): OpResult {
  const rest = normalizeRest(restValue);
  if (rest === 'short' && g.c.shortRests >= 3) {
    throw new RuleError('No puedes hacer más de tres descansos cortos seguidos.');
  }
  if (g.c.turn.pending?.type === 'rest') {
    throw new RuleError('Ya hay un descanso pendiente.');
  }
  const choices: Record<string, RestMove[] | null> = {};
  for (const [id, pc] of g.pcs) {
    if (pc.status === 'dead' || pc.status === 'retired') continue;
    if (pc.status === 'alive' || (rest === 'long' && pc.status === 'down')) {
      choices[id] = null;
    }
  }
  const count = Object.keys(choices).length;
  if (count === 0) {
    throw new RuleError(
      rest === 'short'
        ? 'No queda nadie en pie: solo un descanso largo los despierta.'
        : 'No queda nadie que pueda descansar.',
    );
  }
  const pending: PendingRest = {
    type: 'rest',
    id: g.newId(),
    rest,
    choices,
    callId,
  };
  push(g, pending);
  const lines = [rest === 'short' ? 'Comienza un descanso corto' : 'Comienza un descanso largo'];
  const guide = `${rest === 'short' ? 'Descanso corto' : 'Descanso largo'}: cada personaje elige sus movimientos (${count} personaje${count === 1 ? '' : 's'}).`;
  event(g, 'rest', lines);
  return opResult(lines, guide);
}

function maxMovesFor(g: Game, pc: Character, rest: 'short' | 'long'): number {
  const sheet = sheetOf(pc, g.ix);
  if (rest === 'short') return Math.max(0, sheet.restMoves.short + sheet.restMoves.longInShort);
  return Math.max(0, sheet.restMoves.long);
}

export function chooseRest(g: Game, characterId: string, moves: RestMove[]): OpResult {
  const pending = g.c.turn.pending;
  if (!pending || pending.type !== 'rest') throw new RuleError('No hay un descanso pendiente.');
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes eligen acciones de descanso.');
  for (const id of Object.keys(pending.choices)) {
    const other = g.pcs.get(id);
    if (!other || other.status === 'dead' || other.status === 'retired') delete pending.choices[id];
  }
  if (!(pc.id in pending.choices)) throw new RuleError(`${pc.name} no está en este descanso.`);
  if (!Array.isArray(moves)) throw new RuleError('Los movimientos del descanso deben ser una lista.');
  const max = maxMovesFor(g, pc, pending.rest);
  if (moves.length > max) {
    throw new RuleError(`${pc.name} solo puede elegir ${max} movimiento${max === 1 ? '' : 's'}.`);
  }
  for (const move of moves) {
    if (move.move === 'prepare') continue;
    if (move.move === 'project') {
      if (pending.rest !== 'long') throw new RuleError('Trabajar en un proyecto requiere un descanso largo.');
      if (!move.note || !move.note.trim()) throw new RuleError('Describe el proyecto del descanso.');
      continue;
    }
    if (move.move === 'other') {
      if (!move.note || !move.note.trim()) throw new RuleError('Describe a qué dedicas el descanso.');
      continue;
    }
    const target = resolveWho(g, move.targetId);
    if (!isCharacter(target)) throw new RuleError('Las acciones de descanso se aplican a personajes.');
    if (!g.pcs.has(target.id)) throw new RuleError('El objetivo del descanso no está en la partida.');
    if (move.move === 'stress' && target.id !== pc.id) {
      throw new RuleError('Solo puedes liberar tu propio Estrés durante un descanso.');
    }
  }
  pending.choices[pc.id] = moves.map((move) => ({ ...move }));
  const allChosen = Object.values(pending.choices).every((choice) => choice !== null);
  const lines = [`${pc.name} elige sus acciones de descanso`];
  if (!allChosen) {
    const missing = Object.entries(pending.choices)
      .filter(([, choice]) => choice === null)
      .map(([id]) => g.pcs.get(id)?.name ?? id);
    return opResult(lines, joinSentences([lines[0], `Faltan movimientos de ${joinNames(missing)}`]));
  }
  return finishRest(g);
}

function advanceProject(g: Game, note: string, lines: string[], hidden: string[]): void {
  const key = note
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  const index = g.c.countdowns.findIndex(
    (cd) =>
      cd.id === note ||
      cd.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(key),
  );
  if (index < 0) {
    lines.push(`Proyecto: ${note}`);
    return;
  }
  const cd = g.c.countdowns[index]!;
  const result = advance(cd, 1);
  g.c.countdowns[index] = result.cd;
  if (cd.secret) {
    if (result.fired) hidden.push(`La cuenta secreta ${cd.name} se cumple: ${cd.effect}.`);
    return;
  }
  lines.push(`El proyecto ${cd.name} avanza a ${result.cd.now}`);
  if (result.fired) lines.push(`El proyecto ${cd.name} se completa`);
}

function featureDefsFor(g: Game, pc: Character): Feature[] {
  const map = new Map<string, Feature>();
  const sheet = sheetOf(pc, g.ix);
  for (const entry of sheet.features) map.set(entry.feature.id, entry.feature);
  for (const card of pc.cards) {
    const def = g.ix.card(card.id);
    if (def) map.set(def.feature.id, def.feature);
  }
  for (const stowedId of pc.equip.stowed) {
    const weapon = g.ix.weapon(stowedId);
    if (weapon) {
      for (const feature of weapon.features ?? []) map.set(feature.id, feature);
    }
    const armor = g.ix.armor(stowedId);
    if (armor) {
      for (const feature of armor.features ?? []) map.set(feature.id, feature);
    }
  }
  return [...map.values()];
}

function refreshActionsAndEffects(g: Game, pc: Character, rest: 'short' | 'long'): void {
  const sheet = sheetOf(pc, g.ix);
  const vars = varsOf(pc, sheet);
  const shouldRefresh = (per: string | undefined): boolean =>
    per === 'shortRest' || (rest === 'long' && per === 'longRest');

  for (const feature of featureDefsFor(g, pc)) {
    for (const action of feature.actions ?? []) {
      if (action.uses && shouldRefresh(action.uses.per)) {
        delete pc.used[action.id];
      }
    }
    if (feature.resource && shouldRefresh(feature.resource.per)) {
      let max = 0;
      if (feature.resource.max) {
        try {
          max = Math.max(0, Math.trunc(evalNumber(feature.resource.max, vars)));
        } catch {
          max = 0;
        }
      }
      pc.tokens[feature.id] = feature.resource.refill === 'full' ? max : 0;
    }
  }
  for (const item of pc.items) {
    if (!item.defId) continue;
    const def = g.ix.item(item.defId);
    for (const action of def?.actions ?? []) {
      if (action.uses && shouldRefresh(action.uses.per)) delete pc.used[action.id];
    }
  }
  const keep = (effect: ActiveEffect): boolean => {
    if (effect.duration === 'shortRest') return false;
    if (effect.duration === 'longRest' && rest === 'long') return false;
    return true;
  };
  pc.effects = pc.effects.filter(keep);
  for (const adversary of g.c.scene.adversaries) {
    adversary.effects = adversary.effects.filter(keep);
  }
  clampMarks(g, pc, sheet);
}

function applyRest(g: Game): OpResult {
  const pending = g.c.turn.pending;
  if (!pending || pending.type !== 'rest') throw new RuleError('No hay un descanso pendiente.');
  const rest = pending.rest;
  if (rest === 'short') {
    for (const moves of Object.values(pending.choices)) {
      for (const move of moves ?? []) {
        if (move.move === 'project') throw new RuleError('Trabajar en un proyecto requiere un descanso largo.');
      }
    }
  }
  const lines: string[] = [];
  const hidden: string[] = [];
  let prepareCharacters = 0;
  for (const moves of Object.values(pending.choices)) {
    if ((moves ?? []).some((move) => move.move === 'prepare')) prepareCharacters++;
  }
  const prepareBonus = prepareCharacters >= 2 ? 2 : 1;

  for (const [pcId, rawMoves] of Object.entries(pending.choices)) {
    const pc = g.pcs.get(pcId);
    if (!pc) continue;
    const moves = rawMoves ?? [];
    const longInShort = rest === 'short' ? sheetOf(pc, g.ix).restMoves.longInShort : moves.length;
    for (let index = 0; index < moves.length; index++) {
      const move = moves[index]!;
      const asLong = rest === 'long' || index < longInShort;
      if (move.move === 'prepare') {
        const gained = gainHope(g, pc, prepareBonus, 'descanso');
        if (gained.length > 0) {
          const clause = gained.map((line) => line.replace(`${pc.name} `, '')).join(' y ');
          lines.push(`${pc.name} prepara: ${clause}`);
        }
      } else if (move.move === 'project') {
        advanceProject(g, move.note, lines, hidden);
      } else if (move.move === 'other') {
        lines.push(`${pc.name} dedica su descanso a: ${move.note.trim()}`);
      } else {
        const target = g.pcs.get(move.targetId);
        if (!target) continue;
        let produced: string[];
        if (asLong) {
          const source = rest === 'long' ? 'descanso largo' : 'descanso corto';
          if (move.move === 'wounds') produced = [...clear(g, target, 'hp', 999, source)];
          else if (move.move === 'stress') produced = [...clear(g, target, 'stress', 999, source)];
          else produced = [...clear(g, target, 'armor', 999, source)];
        } else {
          const amount = g.rng.die(4) + tierOf(target.level);
          if (move.move === 'wounds') produced = [...clear(g, target, 'hp', amount, 'descanso corto')];
          else if (move.move === 'stress') produced = [...clear(g, target, 'stress', amount, 'descanso corto')];
          else produced = [...clear(g, target, 'armor', amount, 'descanso corto')];
        }
        if (produced.length === 0) {
          lines.push(
            pc.id === target.id
              ? `${pc.name} se atiende, aunque no lo necesitaba`
              : `${pc.name} atiende a ${target.name}, que no lo necesitaba`,
          );
          continue;
        }
        const clauses = produced.map((line) =>
          line.startsWith(`${target.name} `) ? line.slice(target.name.length + 1) : line,
        );
        const prefix = pc.id === target.id ? `${pc.name} se atiende` : `${pc.name} atiende a ${target.name}`;
        lines.push(`${prefix}: ${clauses.join(' y ')}`);
      }
    }
  }

  for (const pc of g.pcs.values()) {
    if (rest === 'long' && pc.status === 'down') {
      lines.push(...clear(g, pc, 'hp', 1, 'descanso largo'));
      if (pc.status === 'down') {
        pc.status = 'alive';
        removeCondition(pc, 'unconscious');
        lines.push(`${pc.name} se despierta`);
      }
    }
    refreshActionsAndEffects(g, pc, rest);
  }

  if (rest === 'long') {
    for (let index = 0; index < g.c.countdowns.length; index++) {
      const cd = g.c.countdowns[index]!;
      if (cd.kind !== 'longRest') continue;
      const advanced = advance(cd, 1);
      g.c.countdowns[index] = advanced.cd;
      if (advanced.fired) {
        if (cd.secret) hidden.push(`La cuenta secreta ${cd.name} se cumple: ${cd.effect}.`);
        else lines.push(`La cuenta regresiva ${cd.name} se cumple`);
      }
    }
  }

  const longRestCount = [...g.pcs.values()].filter(
    (pc) => pc.status !== 'dead' && pc.status !== 'retired',
  ).length;
  const fearRoll = g.rng.die(4) + (rest === 'long' ? longRestCount : 0);
  lines.push(...gainFear(g, fearRoll, rest === 'long' ? 'descanso largo' : 'descanso corto'));

  if (rest === 'short') g.c.shortRests += 1;
  else g.c.shortRests = 0;

  removePending(g, pending);
  const label = rest === 'short' ? 'Descanso corto' : 'Descanso largo';
  const guide = joinSentences([`${label} terminado`, ...lines, ...hidden, `Miedo del DJ: ${g.c.fear}`]);
  if (lines.length > 0) event(g, 'rest', lines);
  return opResult(lines, guide);
}

export function finishRest(g: Game): OpResult {
  if (!g.c.turn.pending || g.c.turn.pending.type !== 'rest') {
    throw new RuleError('No hay un descanso pendiente.');
  }
  return applyRest(g);
}

export function startSession(g: Game): OpResult {
  g.c.session.number += 1;
  g.c.session.lastActivityAt = g.now;
  const lines = [`Comienza la sesión ${g.c.session.number}`];
  for (const pc of g.pcs.values()) {
    const sheet = sheetOf(pc, g.ix);
    const vars = varsOf(pc, sheet);
    delete pc.used.tag;
    for (const feature of featureDefsFor(g, pc)) {
      for (const action of feature.actions ?? []) {
        if (action.uses && action.uses.per === 'session') delete pc.used[action.id];
      }
      if (feature.resource && feature.resource.per === 'session') {
        let max = 0;
        if (feature.resource.max) {
          try {
            max = Math.max(0, Math.trunc(evalNumber(feature.resource.max, vars)));
          } catch {
            max = 0;
          }
        }
        pc.tokens[feature.id] = feature.resource.refill === 'full' ? max : 0;
      }
    }
    for (const item of pc.items) {
      if (!item.defId) continue;
      const def = g.ix.item(item.defId);
      for (const action of def?.actions ?? []) {
        if (action.uses && action.uses.per === 'session') delete pc.used[action.id];
      }
    }
    pc.effects = pc.effects.filter((effect) => effect.duration !== 'session');
    clampMarks(g, pc, sheet);
  }
  for (const adversary of g.c.scene.adversaries) {
    adversary.effects = adversary.effects.filter((effect) => effect.duration !== 'session');
  }
  event(g, 'rest', lines);
  return opResult(lines, `${lines[0]}. Se renuevan usos, fichas y efectos de sesión.`);
}
