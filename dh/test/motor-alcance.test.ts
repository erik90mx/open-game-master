import { describe, expect, test } from 'vitest';
import { useAction } from '../src/engine/actions.ts';
import { findAdversary } from '../src/engine/game.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import { distanceTo, dentroDeAlcance, reachOf } from '../src/engine/reach.ts';
import { attack, resolveRoll } from '../src/engine/roll-flow.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

describe('alcance y movimiento', () => {
  test('1. orden de distancias, distanceTo y reachOf', () => {
    expect(dentroDeAlcance('melee', 'melee')).toBe(true);
    expect(dentroDeAlcance('melee', 'close')).toBe(false);
    expect(dentroDeAlcance('close', 'melee')).toBe(true);
    expect(dentroDeAlcance(undefined, 'veryFar')).toBe(true);

    const adv = { range: 'far' as const, engaged: ['p1'] };
    expect(distanceTo(adv, 'p1')).toBe('melee');
    expect(distanceTo(adv, 'p2')).toBe('far');

    expect(reachOf('melee', { rolls: true, restrained: false })).toBe('close');
    expect(reachOf('veryClose', { rolls: true, restrained: false })).toBe('close');
    expect(reachOf('melee', { rolls: false, restrained: false })).toBe('melee');
    expect(reachOf('melee', { rolls: true, restrained: true })).toBe('melee');
    expect(reachOf('far', { rolls: true, restrained: false })).toBe('far');
    expect(reachOf(undefined, { rolls: true, restrained: false })).toBeUndefined();
  });

  test('2. al resolver cuerpo a cuerpo se acerca al blanco y deja a los demás', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 2, 1, 2, 1, 2]);
    startCombat(g, [{ name: 'Bandido', count: 2 }]);
    g.c.scene.board = null;
    const bandido = findAdversary(g, 'Bandido 1');
    const otro = findAdversary(g, 'Bandido 2');
    otro.engaged = [kael.id];

    attack(g, kael.id, 'sword', [bandido.id]);
    const fallo = resolveRoll(g, kael.id, {});
    expect(fallo.lines).toContain('Kael se acerca a Bandido 1');
    expect(fallo.guide).toContain('Kael se acerca a Bandido 1');
    expect(bandido.engaged).toEqual([kael.id]);
    expect(otro.engaged).not.toContain(kael.id);

    // Ya pegado al blanco: nada cambia, ni con otros adversarios.
    otro.engaged = [kael.id];
    attack(g, kael.id, 'sword', [bandido.id]);
    const repetido = resolveRoll(g, kael.id, {});
    expect(repetido.lines.join(' ')).not.toContain('se acerca');
    expect(bandido.engaged).toEqual([kael.id]);
    expect(otro.engaged).toEqual([kael.id]);

    // Acción con tirada y alcance cuerpo a cuerpo.
    const accion = g.ix.card('slash')!.feature.actions[0]!;
    accion.range = 'melee';
    otro.engaged = [];
    useAction(g, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [otro.id] });
    const accionRes = resolveRoll(g, kael.id, {});
    expect(accionRes.lines).toContain('Kael se acerca a Bandido 2');
    expect(otro.engaged).toEqual([kael.id]);
    expect(bandido.engaged).not.toContain(kael.id);

    // Alcance mayor: no mueve a nadie.
    const kael2 = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([kael2], [1, 2]);
    startCombat(g2, [{ name: 'Bandido' }]);
    g2.c.scene.board = null;
    const lejano = findAdversary(g2, 'Bandido');
    g2.ix.card('slash')!.feature.actions[0]!.range = 'far';
    lejano.engaged = [kael2.id];
    useAction(g2, kael2.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [lejano.id] });
    const lejanoRes = resolveRoll(g2, kael2.id, {});
    expect(lejanoRes.lines.join(' ')).not.toContain('se acerca');
    expect(lejano.engaged).toEqual([kael2.id]);
  });

  test('3. la guardia rechaza blancos fuera de reachOf y no valida las tiradas del DJ', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido', count: 2 }]);
    g.c.scene.board = null;
    const bandido = findAdversary(g, 'Bandido 1');
    delete bandido.ranges;
    bandido.range = 'far';
    bandido.engaged = [];

    expect(() =>
      attack(g, kael.id, 'sword', [bandido.id], { validateReach: true }),
    ).toThrow(
      'Bandido 1 está lejos y con Espada llegas hasta cerca. Di cómo te acercas.',
    );
    expect(g.c.turn.pending).toBeNull();

    // El DJ decide: sin guardia la tirada se crea igual.
    expect(() => attack(g, kael.id, 'sword', [bandido.id])).not.toThrow();
    expect(g.c.turn.pending?.type).toBe('roll');
  });

  test('5. un personaje Apresado que ataca no cambia de sitio', () => {
    const kael = makePc('p1', 'Kael', {
      conditions: [{ id: 'restrained', name: 'Apresado', until: '', from: '', scene: false }],
    });
    const g = makePartidaGame([kael], [1, 2]);
    startCombat(g, [{ name: 'Bandido' }]);
    g.c.scene.board = null;
    const bandido = findAdversary(g, 'Bandido');
    bandido.range = 'close';
    bandido.engaged = [];

    attack(g, kael.id, 'sword', [bandido.id]);
    const result = resolveRoll(g, kael.id, {});
    expect(bandido.engaged).toEqual([]);
    expect(result.lines.join(' ')).not.toContain('se acerca');
    expect(result.guide).not.toContain('se acerca');
  });
});
