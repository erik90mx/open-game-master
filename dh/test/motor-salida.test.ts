import { describe, expect, test } from 'vitest';
import type {
  PendingDamage,
  PendingDeath,
  PendingRest,
  PendingRoll,
} from '../src/shared/types.ts';
import { findAdversary, push } from '../src/engine/game.ts';
import { leave } from '../src/engine/leave.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import { chooseRest, startRest } from '../src/engine/rest.ts';
import { askRoll } from '../src/engine/roll-flow.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function roll(id: string, characterId: string): PendingRoll {
  return {
    type: 'roll',
    id,
    characterId,
    kind: 'action',
    trait: 'agility',
    difficulty: 10,
    why: 'Prueba',
    adv: [],
    dis: [],
    mods: [],
    weaponId: null,
    action: null,
    scale: 1,
    targets: [],
    suggested: [],
    helpers: [],
    stakes: null,
    threat: null,
    callId: null,
  };
}

function damage(id: string, characterId: string): PendingDamage {
  return {
    type: 'damage',
    id,
    characterId,
    from: 'Bandido',
    amount: 3,
    types: ['physical'],
    direct: false,
    hp: 1,
    options: [],
    callId: null,
  };
}

function death(id: string, characterId: string): PendingDeath {
  return { type: 'death', id, characterId, callId: null };
}

describe('salir de la historia', () => {
  test('1. leave limpia esperas, descansos, blancos y engaged, termina el descanso y avisa si era su espera', () => {
    const kael = makePc('p1', 'Kael');
    const mira = makePc('p2', 'Mira');
    const lyra = makePc('p3', 'Lyra');
    const g = makePartidaGame([kael, mira, lyra]);
    expect(leave(g, lyra.id)).toBeNull();

    startCombat(g, [{ name: 'Bandido' }]);
    const adversary = findAdversary(g, 'Bandido');
    adversary.engaged = [kael.id, mira.id];
    push(g, [roll('r1', mira.id), damage('d1', mira.id), death('x1', mira.id)]);
    g.pcs.delete(mira.id);
    const result = leave(g, mira.id);
    expect(result?.guide).toBe('Mira se va de la escena.');
    expect(g.c.turn.pending).toBeNull();
    expect(g.c.turn.queue).toEqual([]);
    expect(adversary.engaged).toEqual([kael.id]);

    const k2 = makePc('p1', 'Kael');
    const m2 = makePc('p2', 'Mira');
    const l2 = makePc('p3', 'Lyra');
    const g2 = makePartidaGame([k2, m2, l2], [1, 1, 1, 1]);
    startRest(g2, 'short');
    chooseRest(g2, k2.id, [{ move: 'wounds', targetId: m2.id }]);
    const partial = leave(g2, m2.id);
    expect(partial).not.toBeNull();
    expect(g2.c.turn.pending?.type).toBe('rest');
    const restPending = g2.c.turn.pending as PendingRest;
    expect(restPending.choices[m2.id]).toBeUndefined();
    expect(restPending.choices[k2.id]).toEqual([]);
    expect(restPending.choices[l2.id]).toBeNull();
    const finished = leave(g2, l2.id);
    expect(finished?.guide).toContain('Descanso');
    expect(g2.c.turn.pending).toBeNull();
    expect(g2.c.turn.queue).toEqual([]);

    const k3 = makePc('p1', 'Kael');
    const m3 = makePc('p2', 'Mira');
    const g3 = makePartidaGame([k3, m3], [1, 1, 1, 1]);
    startRest(g3, 'short');
    chooseRest(g3, k3.id, [{ move: 'prepare' }]);
    const restDone = leave(g3, m3.id);
    expect(restDone?.guide).toContain('Descanso corto terminado');
    expect(g3.c.turn.pending).toBeNull();
  });

  test('1b. en una tirada de grupo, quien dirige se lleva las reacciones y un participante deja seguir al grupo', () => {
    const kael = makePc('p1', 'Kael');
    const mira = makePc('p2', 'Mira');
    const tobar = makePc('p3', 'Tobar');
    const g = makePartidaGame([kael, mira, tobar]);
    askRoll(g, {
      characters: ['Kael', 'Mira', 'Tobar'],
      leader: 'Kael',
      trait: 'strength',
      difficulty: 12,
      why: 'Trepar',
    });
    expect([g.c.turn.pending, ...g.c.turn.queue]).toHaveLength(3);
    g.pcs.delete(kael.id);
    const leaderLeft = leave(g, kael.id);
    expect(leaderLeft?.guide).toBe('Kael se va de la escena.');
    expect(g.c.turn.pending).toBeNull();
    expect(g.c.turn.queue).toEqual([]);

    const k2 = makePc('p1', 'Kael');
    const m2 = makePc('p2', 'Mira');
    const t2 = makePc('p3', 'Tobar');
    const g2 = makePartidaGame([k2, m2, t2]);
    askRoll(g2, {
      characters: ['Kael', 'Mira', 'Tobar'],
      leader: 'Kael',
      trait: 'strength',
      difficulty: 12,
      why: 'Trepar',
    });
    const groupId = (g2.c.turn.pending as PendingRoll).group?.id;
    const participantLeft = leave(g2, m2.id);
    expect(participantLeft).not.toBeNull();
    const remaining = [g2.c.turn.pending, ...g2.c.turn.queue].filter(
      (entry): entry is PendingRoll => entry?.type === 'roll',
    );
    expect(remaining).toHaveLength(2);
    expect(
      remaining.every(
        (entry) => entry.group?.id === groupId && entry.group?.leaderId === k2.id,
      ),
    ).toBe(true);
    expect(remaining.some((entry) => entry.characterId === m2.id)).toBe(false);
    expect(remaining.some((entry) => entry.characterId === k2.id)).toBe(true);
  });
});
