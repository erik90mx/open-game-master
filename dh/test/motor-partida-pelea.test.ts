import { describe, expect, test } from 'vitest';
import { activate, endCombat, startCombat } from '../src/engine/gm-moves.ts';
import { defend } from '../src/engine/hits.ts';
import { resolveRoll, attack } from '../src/engine/roll-flow.ts';
import { resolveDeath } from '../src/engine/death.ts';
import { chooseRest, startRest } from '../src/engine/rest.ts';
import { findAdversary, findPc } from '../src/engine/game.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

describe('pelea completa', () => {
  test('dos personajes contra tres adversarios, esbirros, muerte y descanso', () => {
    const kael = makePc('p1', 'Kael');
    const lyra = makePc('p2', 'Lyra');
    const g = makePartidaGame(
      [kael, lyra],
      [
        6, 2, 4, // Lyra elimina a las dos ratas
        15, 6, // Bandido golpea a Kael
        14, 6, // Bandido golpea a Kael
        14, 6, // Bandido derriba a Kael
        5, // Kael evita la muerte
        10, 3, 8, // Lyra hiere al Bandido
        9, 3, 5, // Lyra derrota al Bandido
        2, // Dado de Miedo del descanso largo
      ],
      5,
    );

    const start = startCombat(
      g,
      [
        { name: 'Bandido' },
        { name: 'Rata gigante', count: 2 },
      ],
      'Bosque',
    );
    expect(start.budget).toBe(8);
    expect(g.c.scene.adversaries).toHaveLength(3);
    const bandit = findAdversary(g, 'Bandido');
    const rat1 = findAdversary(g, 'Rata gigante 1');

    // Lyra ataca a una rata: el daño en cadena acaba con ambas.
    attack(g, lyra.id, 'sword', [rat1.id]);
    const ratsResult = resolveRoll(g, lyra.id, {});
    expect(ratsResult.guide).toContain('éxito');
    expect(g.c.scene.adversaries.filter((entry) => entry.name.startsWith('Rata')).every((entry) => entry.defeated)).toBe(true);
    expect(bandit.defeated).toBe(false);

    // El bandido golpea tres veces a Kael (se reinicia su activación para la prueba).
    for (let hit = 0; hit < 3; hit++) {
      g.c.turn.activated = [];
      g.c.turn.freeMoves = 1;
      activate(g, bandit.id, { mode: 'attack', targets: [kael.id] });
      expect(g.c.turn.pending?.type).toBe('damage');
      defend(g, kael.id, {});
    }
    expect(kael.marks.hp).toBe(6);
    expect(kael.status).toBe('down');
    expect(g.c.turn.pending?.type).toBe('death');

    // Kael evita la muerte: sigue inconsciente pero no gana cicatriz.
    const death = resolveDeath(g, kael.id, 'avoid');
    expect(death.guide).toContain('evita la muerte');
    expect(kael.scars).toBe(0);
    expect(kael.status).toBe('down');

    // Lyra remata al bandido en dos ataques.
    attack(g, lyra.id, 'sword', [bandit.id]);
    resolveRoll(g, lyra.id, {});
    expect(bandit.defeated).toBe(false);
    attack(g, lyra.id, 'sword', [bandit.id]);
    resolveRoll(g, lyra.id, {});
    expect(bandit.defeated).toBe(true);
    expect(bandit.fate).toBe('dead');
    expect(g.c.scene.adversaries.every((entry) => entry.defeated)).toBe(true);

    const end = endCombat(g, 'derrotados');
    expect(end.guide).toContain('combate');
    expect(g.c.scene.kind).toBe('exploration');

    // Descanso largo: Kael se cura y se despierta; el DJ gana Miedo.
    const fearBefore = g.c.fear;
    startRest(g, 'long');
    chooseRest(g, kael.id, [
      { move: 'wounds', targetId: kael.id },
      { move: 'stress', targetId: kael.id },
    ]);
    chooseRest(g, lyra.id, [{ move: 'prepare' }, { move: 'prepare' }]);
    expect(kael.marks.hp).toBe(0);
    expect(kael.status).toBe('alive');
    expect(g.c.fear).toBe(Math.min(12, fearBefore + 2 + 2));
    expect(findPc(g, 'Kael').id).toBe('p1');
    expect(g.out.some((draft) => draft.kind === 'roll')).toBe(true);
    expect(g.out.some((draft) => draft.kind === 'event')).toBe(true);
  });
});
