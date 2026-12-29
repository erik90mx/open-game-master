import type { Character, DeathMove, PendingDeath } from '../shared/types.ts';
import { RuleError } from './error.ts';
import {
  anyStanding,
  event,
  isCharacter,
  joinSentences,
  opResult,
  pruneInvalidPending,
  push,
  removePending,
  removePendingForCharacter,
  resolveWho,
} from './game.ts';
import type { Game, OpResult } from './game.ts';
import { addCondition, clear, removeCondition } from './resources.ts';
import { rollDuality } from './rolls.ts';
import { sheetOf } from './sheet.ts';

function findPendingDeath(g: Game, characterId: string): PendingDeath | undefined {
  const all = [g.c.turn.pending, ...g.c.turn.queue];
  return all.find(
    (pending): pending is PendingDeath =>
      pending?.type === 'death' && pending.characterId === characterId,
  );
}

export function startDeath(g: Game, characterId: string, callId: string | null = null): OpResult {
  const pc = resolveWho(g, characterId);
  if (!isCharacter(pc)) throw new RuleError('Solo los personajes hacen movimientos de muerte.');
  const sheet = sheetOf(pc, g.ix);
  const existing = findPendingDeath(g, pc.id);
  if (!existing) {
    if (pc.status !== 'down' && pc.marks.hp < sheet.hpMax) {
      throw new RuleError(`${pc.name} no está al borde de la muerte.`);
    }
    push(g, {
      type: 'death',
      id: g.newId(),
      characterId: pc.id,
      callId,
    });
  }
  if (pc.status !== 'down') pc.status = 'down';
  const lines = [`${pc.name} debe elegir un movimiento de muerte`];
  return opResult(lines, joinSentences([lines[0], 'Gloria, Evitar la muerte o Arriesgarlo todo']));
}

function normalizeMove(value: string): DeathMove {
  const key = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (['blaze', 'gloria'].includes(key)) return 'blaze';
  if (['avoid', 'evitar', 'evitar la muerte'].includes(key)) return 'avoid';
  if (['risk', 'arriesgar', 'arriesgarlo todo', 'arriesgar todo'].includes(key)) return 'risk';
  throw new RuleError(`Movimiento de muerte desconocido: ${value}.`);
}

export function resolveDeath(
  g: Game,
  characterIdOrMove: string,
  maybeMove?: string | { move?: string; words?: string },
  maybeWords?: string | { words?: string },
): OpResult {
  const moveObject =
    maybeMove && typeof maybeMove === 'object' ? maybeMove : undefined;
  const words =
    moveObject?.words ?? (typeof maybeWords === 'string' ? maybeWords : maybeWords?.words);
  const removed = pruneInvalidPending(g);
  const rawId = characterIdOrMove;
  const removedOwn = removed.some(
    (entry) => entry.type === 'death' && entry.characterId === rawId,
  );
  if (maybeMove === undefined && removed.some((entry) => entry.type === 'death')) {
    const lines = ['Se omite el movimiento de muerte de quien ya no puede actuar'];
    return opResult(lines, joinSentences(lines));
  }
  let pc: Character;
  let moveValue: string;
  if (maybeMove === undefined) {
    const move = normalizeMove(characterIdOrMove);
    const pending = [g.c.turn.pending, ...g.c.turn.queue].find(
      (entry): entry is PendingDeath => entry?.type === 'death',
    );
    if (!pending) throw new RuleError('No hay un movimiento de muerte pendiente.');
    const found = g.pcs.get(pending.characterId);
    if (!found) throw new RuleError('El personaje del movimiento de muerte no existe.');
    pc = found;
    moveValue = move;
  } else {
    const pendingById = [g.c.turn.pending, ...g.c.turn.queue].find(
      (entry): entry is PendingDeath => entry?.type === 'death' && entry.id === characterIdOrMove,
    );
    if (pendingById) {
      const found = g.pcs.get(pendingById.characterId);
      if (!found) throw new RuleError('El personaje del movimiento de muerte no existe.');
      pc = found;
    } else {
      let target;
      try {
        target = resolveWho(g, characterIdOrMove);
      } catch (error) {
        if (removedOwn) {
          const lines = ['Se omite el movimiento de muerte de quien ya no está en la mesa'];
          return opResult(lines, joinSentences(lines));
        }
        throw error;
      }
      if (!isCharacter(target)) throw new RuleError('Solo los personajes hacen movimientos de muerte.');
      pc = target;
    }
    moveValue = moveObject?.move ?? (maybeMove as string);
  }
  const move = normalizeMove(moveValue);
  const sheet = sheetOf(pc, g.ix);
  const pending = findPendingDeath(g, pc.id);
  if (removedOwn && !pending && pc.status !== 'down') {
    const lines = [`Se omite el movimiento de muerte de ${pc.name}`];
    return opResult(lines, joinSentences(lines));
  }
  if (!pending && pc.status !== 'down' && pc.marks.hp < sheet.hpMax) {
    throw new RuleError(`${pc.name} no está al borde de la muerte.`);
  }
  removePendingForCharacter(g, pc.id);
  const lines: string[] = [];
  let blazeGuide = '';

  if (move === 'blaze') {
    pc.status = 'dead';
    removeCondition(pc, 'unconscious');
    lines.push(`${pc.name} elige Gloria: su última acción será un crítico automático y luego muere`);
    if (words) lines.push(`${pc.name}: «${words}»`);
    blazeGuide = `Narra esa acción como un crítico automático y despide al personaje; es hora de despedirlo.${words ? ` Últimas palabras: ${words}.` : ''}`;
  } else if (move === 'avoid') {
    const die = g.rng.die(sheet.hopeDie);
    if (die <= pc.level) {
      pc.scars += 1;
      const newSheet = sheetOf(pc, g.ix);
      pc.hope = Math.min(pc.hope, newSheet.hopeMax);
      if (newSheet.hopeMax <= 0) {
        pc.status = 'dead';
        lines.push(`${pc.name} evita la muerte (${die} ≤ ${pc.level}) pero pierde su última casilla de Esperanza y muere`);
      } else {
        pc.status = 'down';
        addCondition(pc, 'unconscious', 'Inconsciente', 'Recibir 1 PV o completar un descanso largo', 'Evitar la muerte', false);
        lines.push(`${pc.name} evita la muerte (${die} ≤ ${pc.level}) y gana una cicatriz (${pc.scars})`);
      }
    } else {
      pc.status = 'down';
      addCondition(pc, 'unconscious', 'Inconsciente', 'Recibir 1 PV o completar un descanso largo', 'Evitar la muerte', false);
      lines.push(`${pc.name} evita la muerte (${die} > ${pc.level}) y cae inconsciente`);
    }
  } else {
    lines.push(`${pc.name} elige Arriesgarlo todo`);
    const roll = rollDuality(
      {
        mods: [],
        adv: 0,
        dis: 0,
        helpDice: [],
        difficulty: null,
        hopeDie: sheet.hopeDie,
        fearDie: sheet.fearDie,
        kind: 'action',
      },
      g.rng,
    );
    lines.push(`Esperanza ${roll.hope}, Miedo ${roll.fear}`);
    if (roll.hope > roll.fear) {
      let total = roll.hope;
      const hpBefore = pc.marks.hp;
      const hpClear = Math.min(total, hpBefore);
      if (hpClear > 0) {
        lines.push(...clear(g, pc, 'hp', hpClear, 'Arriesgarlo todo'));
        total -= hpClear;
      }
      if (total > 0) {
        lines.push(...clear(g, pc, 'stress', total, 'Arriesgarlo todo'));
      }
      pc.status = 'alive';
      removeCondition(pc, 'unconscious');
      if (lines.length === 0) lines.push(`${pc.name} se arriesga y se mantiene en pie`);
    } else if (roll.fear > roll.hope) {
      pc.status = 'dead';
      removeCondition(pc, 'unconscious');
      lines.push(`${pc.name} se arriesga: Miedo ${roll.fear} supera a Esperanza ${roll.hope} y muere`);
    } else {
      lines.push(...clear(g, pc, 'hp', 999, 'Arriesgarlo todo'));
      lines.push(...clear(g, pc, 'stress', 999, 'Arriesgarlo todo'));
      pc.status = 'alive';
      removeCondition(pc, 'unconscious');
      lines.push(`${pc.name} iguala Esperanza y Miedo`);
    }
  }

  if (pending) removePending(g, pending);
  event(g, 'death', lines);
  let guide = blazeGuide ? `${joinSentences(lines)}\n${blazeGuide}` : joinSentences(lines);
  const otroMovimiento = [g.c.turn.pending, ...g.c.turn.queue].some(
    (entry) => entry?.type === 'death',
  );
  if (!anyStanding(g) && !otroMovimiento) {
    const hayDown = [...g.pcs.values()].some((entry) => entry.status === 'down');
    const aviso = hayDown
      ? 'No queda nadie en pie. No pidas jugadas: si el combate sigue abierto, ciérralo con `terminar_combate`; cuenta qué pasa mientras están inconscientes y en qué situación, peor que antes, van a despertar. La mesa les ofrece el descanso largo con el que despiertan.'
      : 'No queda nadie del grupo. Cierra la escena sin pedir jugadas: quien jugaba traerá a otro personaje y lo sumarás a la historia.';
    guide = `${guide}\n${aviso}`;
  }
  return opResult(lines, guide);
}
