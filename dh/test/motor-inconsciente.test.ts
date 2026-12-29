import { describe, expect, test } from 'vitest';
import type { PendingRest } from '../src/shared/types.ts';
import { resolveDeath } from '../src/engine/death.ts';
import { anyStanding, findPc } from '../src/engine/game.ts';
import { endCombat, startCombat } from '../src/engine/gm-moves.ts';
import { mark } from '../src/engine/resources.ts';
import { chooseRest, startRest } from '../src/engine/rest.ts';
import { runTool } from '../src/gm/tools.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

describe('inconsciente y sin nadie en pie', () => {
  test('1. anyStanding y descanso corto solo con quien está de pie', () => {
    const kael = makePc('p1', 'Kael');
    const mira = makePc('p2', 'Mira', { status: 'down' });
    const g = makePartidaGame([kael, mira], [2], 2);
    expect(anyStanding(g)).toBe(true);
    const started = startRest(g, 'short');
    const pending = g.c.turn.pending as PendingRest;
    expect(Object.keys(pending.choices)).toEqual([kael.id]);
    expect(pending.choices[mira.id]).toBeUndefined();
    expect(started.guide).toContain('(1 personaje)');
    expect(started.guide).not.toContain('2 personajes');
    kael.status = 'down';
    expect(anyStanding(g)).toBe(false);
  });

  test('2. descanso largo con caído, muerto y retirado; el Miedo suma solo a quienes no están fuera', () => {
    const kael = makePc('p1', 'Kael', { status: 'down' });
    const mira = makePc('p2', 'Mira', { status: 'dead' });
    const lyra = makePc('p3', 'Lyra', { status: 'retired' });
    const g = makePartidaGame([kael, mira, lyra], [2], 2);
    const started = startRest(g, 'long');
    const pending = g.c.turn.pending as PendingRest;
    expect(Object.keys(pending.choices)).toEqual([kael.id]);
    expect(pending.choices[mira.id]).toBeUndefined();
    expect(pending.choices[lyra.id]).toBeUndefined();
    expect(started.guide).toContain('(1 personaje)');
    chooseRest(g, kael.id, []);
    expect(kael.status).toBe('alive');
    expect(mira.status).toBe('dead');
    expect(lyra.status).toBe('retired');
    expect(g.c.fear).toBe(2 + 2 + 1);
  });

  test('3. errores de descanso cuando no hay nadie que pueda elegir', () => {
    const caido = makePc('p1', 'Kael', { status: 'down' });
    const gShort = makePartidaGame([caido]);
    expect(() => startRest(gShort, 'short')).toThrow(
      'No queda nadie en pie: solo un descanso largo los despierta.',
    );
    expect(gShort.c.turn.pending).toBeNull();
    expect(gShort.out).toHaveLength(0);

    const muerto = makePc('p1', 'Kael', { status: 'dead' });
    const retirado = makePc('p2', 'Mira', { status: 'retired' });
    const gLong = makePartidaGame([muerto, retirado]);
    expect(() => startRest(gLong, 'long')).toThrow('No queda nadie que pueda descansar.');
    expect(gLong.c.turn.pending).toBeNull();
    expect(gLong.out).toHaveLength(0);
    expect(() => startRest(gLong, 'short')).toThrow(
      'No queda nadie en pie: solo un descanso largo los despierta.',
    );
  });

  test('4. se_van y sus alias dejan a los adversarios en fled con su línea', () => {
    for (const fate of ['se_van', 'se van', 'left']) {
      const kael = makePc('p1', 'Kael');
      const g = makePartidaGame([kael]);
      startCombat(g, [{ name: 'Bandido' }]);
      const ended = endCombat(g, fate);
      expect(ended.lines).toEqual(['Los que quedaban se van', 'Fin del combate']);
      expect(g.c.scene.adversaries[0]!.fate).toBe('fled');
      expect(g.c.scene.kind).toBe('exploration');
    }

    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const outcome = runTool(g, {
      id: 'c1',
      name: 'terminar_combate',
      arguments: JSON.stringify({ como: 'se_van' }),
    });
    expect(outcome.failed).toBeUndefined();
    expect(outcome.result).toContain('Los que quedaban se van');
    expect(g.c.scene.adversaries[0]!.fate).toBe('fled');
  });

  test('5. guías de muerte con alguien caído, sin nadie del grupo y con otro movimiento pendiente', () => {
    const avisoDown =
      'No queda nadie en pie. No pidas jugadas: si el combate sigue abierto, ciérralo con `terminar_combate`; cuenta qué pasa mientras están inconscientes y en qué situación, peor que antes, van a despertar. La mesa les ofrece el descanso largo con el que despiertan.';
    const avisoVacio =
      'No queda nadie del grupo. Cierra la escena sin pedir jugadas: quien jugaba traerá a otro personaje y lo sumarás a la historia.';

    const kael = makePc('p1', 'Kael');
    const solo = makePartidaGame([kael], [1]);
    mark(solo, kael.id, 'hp', 10, 'prueba');
    const down = resolveDeath(solo, kael.id, 'avoid');
    expect(down.guide).toContain(avisoDown);
    expect(down.lines.join(' ')).not.toContain('No queda nadie en pie');
    expect(JSON.stringify(solo.out)).not.toContain('No queda nadie en pie');

    const k2 = makePc('p1', 'Kael', { status: 'down' });
    const m2 = makePc('p2', 'Mira', { status: 'down' });
    const dos = makePartidaGame([k2, m2], [1]);
    mark(dos, k2.id, 'hp', 10, 'prueba');
    mark(dos, m2.id, 'hp', 10, 'prueba');
    const conOtro = resolveDeath(dos, k2.id, 'avoid');
    expect(conOtro.guide).not.toContain('No queda nadie en pie');

    const k3 = makePc('p1', 'Kael');
    const muerto = makePartidaGame([k3], []);
    mark(muerto, k3.id, 'hp', 10, 'prueba');
    const blaze = resolveDeath(muerto, k3.id, 'blaze', 'Adiós');
    expect(blaze.guide).toContain(avisoVacio);
    expect(blaze.guide).toContain('Gloria');
    expect(blaze.guide).toContain('Adiós');
    expect(blaze.lines.join(' ')).not.toContain('No queda nadie del grupo');
    expect(JSON.stringify(muerto.out)).not.toContain('No queda nadie del grupo');

    const k4 = makePc('p1', 'Kael');
    const m4 = makePc('p2', 'Mira');
    const acompanado = makePartidaGame([k4, m4], [1]);
    mark(acompanado, k4.id, 'hp', 10, 'prueba');
    const conPie = resolveDeath(acompanado, k4.id, 'avoid');
    expect(conPie.guide).not.toContain('No queda nadie');
    expect(findPc(acompanado, 'Mira').status).toBe('alive');
  });
});
