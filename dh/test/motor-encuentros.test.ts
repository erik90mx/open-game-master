import { describe, expect, test } from 'vitest';
import type { Countdown, DualityOutcome } from '../src/shared/types.ts';
import { advance, tickFor } from '../src/engine/countdown.ts';
import { budgetFor, costOf, rateEncounter } from '../src/engine/encounter.ts';

function countdown(overrides: Partial<Countdown> = {}): Countdown {
  return {
    id: 'cd1',
    name: 'Ritual',
    now: 5,
    start: 5,
    kind: 'progress',
    loop: false,
    effect: 'El ritual se completa',
    secret: false,
    ...overrides,
  };
}

describe('presupuesto de encuentros', () => {
  test('budgetFor es 3 por personaje más 2', () => {
    expect(budgetFor(4)).toBe(14);
    expect(budgetFor(1)).toBe(5);
    expect(budgetFor(6)).toBe(20);
  });

  test('costOf suma por tipo y agrupa esbirros por tamaño del grupo', () => {
    expect(costOf([{ type: 'minion', tier: 1, count: 4 }], 4)).toBe(1);
    expect(costOf([{ type: 'minion', tier: 1, count: 5 }], 4)).toBe(2);
    expect(costOf([{ type: 'social', tier: 1, count: 1 }], 4)).toBe(1);
    expect(costOf([{ type: 'support', tier: 1, count: 2 }], 4)).toBe(2);
    expect(costOf([{ type: 'horde', tier: 1, count: 1 }], 4)).toBe(2);
    expect(costOf([{ type: 'ranged', tier: 1, count: 1 }], 4)).toBe(2);
    expect(costOf([{ type: 'skulk', tier: 1, count: 1 }], 4)).toBe(2);
    expect(costOf([{ type: 'standard', tier: 1, count: 1 }], 4)).toBe(2);
    expect(costOf([{ type: 'leader', tier: 1, count: 1 }], 4)).toBe(3);
    expect(costOf([{ type: 'bruiser', tier: 1, count: 1 }], 4)).toBe(4);
    expect(costOf([{ type: 'solo', tier: 1, count: 1 }], 4)).toBe(5);
    expect(
      costOf(
        [
          { type: 'standard', tier: 1, count: 2 },
          { type: 'leader', tier: 1, count: 1 },
        ],
        4,
      ),
    ).toBe(7);
  });

  test('rateEncounter aplica −2 por dos o más solitarios', () => {
    const rating = rateEncounter(
      [
        { type: 'solo', tier: 2, count: 1 },
        { type: 'solo', tier: 2, count: 1 },
      ],
      4,
      2,
    );
    expect(rating.cost).toBe(8);
    expect(rating.budget).toBe(14);
    expect(rating.level).toBe('fácil');
    expect(rating.note).toContain('solitarios');
  });

  test('rateEncounter suma +1 si hay un adversario de rango menor', () => {
    const rating = rateEncounter([{ type: 'bruiser', tier: 1, count: 1 }], 4, 2);
    expect(rating.cost).toBe(5);
    expect(rating.note).toContain('rango menor');
  });

  test('rateEncounter suma +1 sin brutos, hordas, líderes ni solitarios', () => {
    const light = rateEncounter([{ type: 'standard', tier: 2, count: 1 }], 4, 2);
    expect(light.cost).toBe(3);
    expect(light.note).toContain('sin brutos');

    const withBruiser = rateEncounter([{ type: 'bruiser', tier: 2, count: 1 }], 4, 2);
    expect(withBruiser.cost).toBe(4);
    expect(withBruiser.note).not.toContain('sin brutos');
  });

  test('rateEncounter clasifica fácil, justo, difícil y mortal', () => {
    const pcs = 1;
    expect(rateEncounter([{ type: 'bruiser', tier: 1, count: 1 }], pcs, 1).level).toBe('fácil');
    expect(rateEncounter([{ type: 'solo', tier: 1, count: 1 }], pcs, 1)).toMatchObject({
      cost: 5,
      budget: 5,
      level: 'justo',
    });
    expect(
      rateEncounter(
        [
          { type: 'bruiser', tier: 1, count: 1 },
          { type: 'standard', tier: 1, count: 1 },
        ],
        pcs,
        1,
      ).level,
    ).toBe('difícil');
    expect(
      rateEncounter(
        [
          { type: 'bruiser', tier: 1, count: 1 },
          { type: 'bruiser', tier: 1, count: 1 },
        ],
        pcs,
        1,
      ).level,
    ).toBe('mortal');
  });

  test('rateEncounter combina ajustes de la lista', () => {
    const rating = rateEncounter(
      [
        { type: 'solo', tier: 1, count: 1 },
        { type: 'solo', tier: 1, count: 1 },
      ],
      4,
      2,
    );
    expect(rating.cost).toBe(9);
    expect(rating.note).toContain('solitarios');
    expect(rating.note).toContain('rango menor');
  });
});

describe('cuentas regresivas', () => {
  test('tickFor sigue la tabla de cada tipo', () => {
    const outcomes: DualityOutcome[] = [
      'crit',
      'successHope',
      'successFear',
      'failHope',
      'failFear',
      'success',
      'fail',
    ];
    for (const outcome of outcomes) {
      expect(tickFor('each', outcome)).toBe(1);
      expect(tickFor('longRest', outcome)).toBe(1);
      expect(tickFor('manual', outcome)).toBe(0);
    }
    expect(tickFor('progress', 'crit')).toBe(3);
    expect(tickFor('progress', 'successHope')).toBe(2);
    expect(tickFor('progress', 'successFear')).toBe(1);
    expect(tickFor('progress', 'failHope')).toBe(0);
    expect(tickFor('progress', 'failFear')).toBe(0);
    expect(tickFor('progress', 'success')).toBe(0);

    expect(tickFor('consequence', 'successFear')).toBe(1);
    expect(tickFor('consequence', 'failHope')).toBe(2);
    expect(tickFor('consequence', 'failFear')).toBe(3);
    expect(tickFor('consequence', 'crit')).toBe(0);
    expect(tickFor('consequence', 'successHope')).toBe(0);
  });

  test('advance baja sin mutar y dispara al llegar a 0', () => {
    const cd = countdown();
    const partial = advance(cd, 2);
    expect(partial.cd.now).toBe(3);
    expect(partial.fired).toBe(false);
    expect(cd.now).toBe(5);

    const exact = advance(cd, 5);
    expect(exact.cd.now).toBe(0);
    expect(exact.fired).toBe(true);

    const over = advance(cd, 9);
    expect(over.cd.now).toBe(0);
    expect(over.fired).toBe(true);
  });

  test('advance con loop vuelve a start al dispararse', () => {
    const cd = countdown({ now: 2, start: 4, loop: true });
    const still = advance(cd, 1);
    expect(still.cd.now).toBe(1);
    expect(still.fired).toBe(false);

    const fired = advance(cd, 2);
    expect(fired.cd.now).toBe(4);
    expect(fired.fired).toBe(true);
  });
});
