import { describe, expect, test } from 'vitest';
import { fixedRng } from '../src/engine/formula.ts';
import {
  outcomeName,
  rollDuality,
  rollGm,
  settle,
  spotlightAfter,
} from '../src/engine/rolls.ts';

describe('tirada de dualidad', () => {
  test('éxito con Esperanza suma dados y modificadores', () => {
    const roll = rollDuality(
      {
        mods: [
          { label: 'Agilidad', value: 2 },
          { label: 'Experiencia', value: 1 },
        ],
        adv: 0,
        dis: 0,
        helpDice: [],
        difficulty: 10,
        hopeDie: 12,
        fearDie: 12,
        kind: 'action',
      },
      fixedRng([5, 3]),
    );
    expect(roll.hope).toBe(5);
    expect(roll.fear).toBe(3);
    expect(roll.extra).toBeNull();
    expect(roll.extraRolls).toEqual([]);
    expect(roll.total).toBe(11);
    expect(roll.success).toBe(true);
    expect(roll.outcome).toBe('successHope');
    expect(roll.parts.reduce((sum, part) => sum + part.value, 0)).toBe(11);
    expect(roll.parts).toContainEqual({ label: 'Agilidad', value: 2 });
    expect(spotlightAfter(roll.outcome)).toBe('players');
    expect(outcomeName(roll.outcome)).toBe('éxito con Esperanza');
  });

  test('éxito y fallo con Miedo, y fallo con Esperanza', () => {
    const successFear = rollDuality(
      { mods: [], difficulty: 10, kind: 'action' },
      fixedRng([3, 6]),
    );
    expect(successFear.total).toBe(9);
    expect(successFear.success).toBe(false);
    expect(successFear.outcome).toBe('failFear');
    expect(spotlightAfter(successFear.outcome)).toBe('gm');

    const okFear = rollDuality(
      { mods: [{ label: 'Bono', value: 2 }], difficulty: 10, kind: 'action' },
      fixedRng([3, 6]),
    );
    expect(okFear.total).toBe(11);
    expect(okFear.success).toBe(true);
    expect(okFear.outcome).toBe('successFear');
    expect(outcomeName(okFear.outcome)).toBe('éxito con Miedo');
    expect(spotlightAfter(okFear.outcome)).toBe('gm');

    const failHope = rollDuality(
      { mods: [], difficulty: 20, kind: 'action' },
      fixedRng([6, 3]),
    );
    expect(failHope.success).toBe(false);
    expect(failHope.outcome).toBe('failHope');
    expect(outcomeName(failHope.outcome)).toBe('fallo con Esperanza');
    expect(spotlightAfter(failHope.outcome)).toBe('gm');
  });

  test('dados iguales es crítico automático aunque falle el total', () => {
    const roll = rollDuality(
      { mods: [], difficulty: 99, kind: 'action' },
      fixedRng([7, 7]),
    );
    expect(roll.success).toBe(true);
    expect(roll.outcome).toBe('crit');
    expect(outcomeName(roll.outcome)).toBe('crítico');
    expect(spotlightAfter(roll.outcome)).toBe('players');
  });

  test('iguales con desventaja que baja el total sigue siendo crítico', () => {
    const roll = rollDuality(
      { mods: [], adv: 0, dis: 1, helpDice: [], difficulty: 100, kind: 'action' },
      fixedRng([5, 5, 6]),
    );
    expect(roll.extra).toEqual({ kind: 'disadvantage', value: 6 });
    expect(roll.extraRolls).toEqual([{ kind: 'disadvantage', sides: 6, value: 6, used: true }]);
    expect(roll.total).toBe(4);
    expect(roll.success).toBe(true);
    expect(roll.outcome).toBe('crit');
  });

  test('ventaja y desventaja se cancelan y no tiran dados extra', () => {
    const roll = rollDuality(
      { mods: [], adv: 2, dis: 2, helpDice: [], difficulty: 5, kind: 'action' },
      fixedRng([4, 6]),
    );
    expect(roll.hope).toBe(4);
    expect(roll.fear).toBe(6);
    expect(roll.total).toBe(10);
    expect(roll.extra).toBeNull();
    expect(roll.extraRolls).toEqual([]);
  });

  test('varias fuentes propias de ventaja solo tiran un d6', () => {
    const roll = rollDuality(
      { mods: [], adv: 3, dis: 0, helpDice: [], difficulty: 12, kind: 'action' },
      fixedRng([4, 5, 6]),
    );
    expect(roll.extra).toEqual({ kind: 'advantage', value: 6 });
    expect(roll.extraRolls).toEqual([{ kind: 'advantage', sides: 6, value: 6, used: true }]);
    expect(roll.total).toBe(15);
  });

  test('varias desventajas solo restan un d6', () => {
    const roll = rollDuality(
      { mods: [], adv: 0, dis: 3, helpDice: [], difficulty: 20, kind: 'action' },
      fixedRng([7, 5, 2]),
    );
    expect(roll.extra).toEqual({ kind: 'disadvantage', value: 2 });
    expect(roll.extraRolls).toHaveLength(1);
    expect(roll.total).toBe(10);
  });

  test('la ayuda gana a la ventaja propia al cancelar', () => {
    const roll = rollDuality(
      { mods: [], adv: 1, dis: 1, helpDice: [8], difficulty: 10, kind: 'action' },
      fixedRng([5, 3, 7]),
    );
    expect(roll.extra).toEqual({ kind: 'advantage', value: 7 });
    expect(roll.extraRolls).toEqual([{ kind: 'advantage', sides: 8, value: 7, used: true }]);
    expect(roll.total).toBe(15);
  });

  test('con ayuda y ventaja propia solo se suma el dado más alto', () => {
    const roll = rollDuality(
      { mods: [], adv: 1, dis: 0, helpDice: [8, 6], difficulty: 10, kind: 'action' },
      fixedRng([5, 3, 2, 7, 4]),
    );
    expect(roll.extra).toEqual({ kind: 'advantage', value: 7 });
    expect(roll.extraRolls).toEqual([
      { kind: 'advantage', sides: 6, value: 2, used: false },
      { kind: 'advantage', sides: 8, value: 7, used: true },
      { kind: 'advantage', sides: 6, value: 4, used: false },
    ]);
    expect(roll.total).toBe(15);
  });

  test('reacción con iguales es crítico y no genera Esperanza ni Miedo', () => {
    const roll = rollDuality(
      { mods: [], adv: 0, dis: 0, helpDice: [8], difficulty: 99, kind: 'reaction' },
      fixedRng([4, 4]),
    );
    expect(roll.extra).toBeNull();
    expect(roll.extraRolls).toEqual([]);
    expect(roll.success).toBe(true);
    expect(roll.outcome).toBe('crit');
    expect(outcomeName(roll.outcome)).toBe('crítico');
  });

  test('reacción normal solo usa success/fail y no acepta ayuda', () => {
    const ok = rollDuality(
      { mods: [], adv: 0, dis: 0, helpDice: [8], difficulty: 12, kind: 'reaction' },
      fixedRng([5, 7]),
    );
    expect(ok.success).toBe(true);
    expect(ok.outcome).toBe('success');
    expect(ok.extraRolls).toEqual([]);

    const fail = rollDuality(
      { mods: [], difficulty: 20, kind: 'reaction' },
      fixedRng([6, 3]),
    );
    expect(fail.success).toBe(false);
    expect(fail.outcome).toBe('fail');
    expect(outcomeName(fail.outcome)).toBe('fallo');
  });

  test('sin dificultad queda pendiente de settle salvo crítico', () => {
    const pending = rollDuality(
      { mods: [{ label: 'Bono', value: 2 }], difficulty: null, kind: 'action' },
      fixedRng([5, 3]),
    );
    expect(pending.total).toBe(10);
    expect(pending.success).toBeNull();
    expect(pending.outcome).toBeNull();

    const settled = settle(pending, 10);
    expect(settled.success).toBe(true);
    expect(settled.outcome).toBe('successHope');

    const crit = rollDuality(
      { mods: [], difficulty: null, kind: 'action' },
      fixedRng([6, 6]),
    );
    expect(crit.success).toBe(true);
    expect(crit.outcome).toBe('crit');
  });

  test('forceCrit fuerza crítico con dados distintos', () => {
    const roll = rollDuality(
      { mods: [], difficulty: 99, kind: 'attack', forceCrit: true },
      fixedRng([3, 9]),
    );
    expect(roll.success).toBe(true);
    expect(roll.outcome).toBe('crit');
  });

  test('nombres y foco de todos los resultados', () => {
    expect(outcomeName('successFear')).toBe('éxito con Miedo');
    expect(outcomeName('failFear')).toBe('fallo con Miedo');
    expect(spotlightAfter('successHope')).toBe('players');
    expect(spotlightAfter('crit')).toBe('players');
    expect(spotlightAfter('successFear')).toBe('gm');
    expect(spotlightAfter('failHope')).toBe('gm');
    expect(spotlightAfter('failFear')).toBe('gm');
  });
});

describe('tirada del DJ', () => {
  test('d20 + bono contra Evasión', () => {
    const hit = rollGm({ bonus: 2, adv: 0, evasion: 15 }, fixedRng([15]));
    expect(hit).toEqual({ dice: [15], d20: 15, total: 17, hit: true, crit: false });

    const miss = rollGm({ bonus: 0, adv: 0, evasion: 16 }, fixedRng([15]));
    expect(miss.hit).toBe(false);
    expect(miss.crit).toBe(false);
  });

  test('20 natural acierta y es crítico aunque el total no llegue', () => {
    const roll = rollGm({ bonus: -5, adv: 0, evasion: 99 }, fixedRng([20]));
    expect(roll.d20).toBe(20);
    expect(roll.total).toBe(15);
    expect(roll.hit).toBe(true);
    expect(roll.crit).toBe(true);
  });

  test('ventaja y desventaja usan 2d20 y toman el mejor o el peor', () => {
    const adv = rollGm({ bonus: 0, adv: 1, evasion: 15 }, fixedRng([5, 18]));
    expect(adv.dice).toEqual([5, 18]);
    expect(adv.d20).toBe(18);
    expect(adv.hit).toBe(true);

    const dis = rollGm({ bonus: 0, adv: -1, evasion: 15 }, fixedRng([5, 18]));
    expect(dis.dice).toEqual([5, 18]);
    expect(dis.d20).toBe(5);
    expect(dis.hit).toBe(false);

    const advCrit = rollGm({ bonus: 0, adv: 1, evasion: 99 }, fixedRng([4, 20]));
    expect(advCrit.crit).toBe(true);
    expect(advCrit.hit).toBe(true);

    const disNoCrit = rollGm({ bonus: 0, adv: -1, evasion: 10 }, fixedRng([20, 4]));
    expect(disNoCrit.d20).toBe(4);
    expect(disNoCrit.crit).toBe(false);
  });
});
