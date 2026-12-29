import { describe, expect, test } from 'vitest';
import { RuleError } from '../src/engine/error.ts';
import {
  describeFormula,
  evalNumber,
  fixedRng,
  maxDice,
  rollFormula,
  webRng,
} from '../src/engine/formula.ts';

describe('fórmulas', () => {
  test('evalúa números, variables, paréntesis y funciones', () => {
    expect(evalNumber('(@prof) * 2 + 1 - 3', { prof: 2 })).toBe(2);
    expect(evalNumber('max(2, 5) + min(3, 1)', {})).toBe(6);
    expect(evalNumber('@level + (4 - 2) * 3', { level: 3 })).toBe(9);
    expect(evalNumber('+@strength', { strength: 2 })).toBe(2);
  });

  test('divide redondeando hacia arriba', () => {
    expect(evalNumber('7 / 2', {})).toBe(4);
    expect(evalNumber('1 / 2 + 1 / 2', {})).toBe(2);
    expect(evalNumber('8 / 2', {})).toBe(4);
  });

  test('rechaza variables desconocidas y dados en evalNumber', () => {
    expect(() => evalNumber('@desconocida', {})).toThrow(RuleError);
    expect(() => evalNumber('1d6', {})).toThrow(RuleError);
    expect(() => evalNumber('4 / 0', {})).toThrow(RuleError);
  });

  test('describeFormula resuelve variables y dados', () => {
    expect(describeFormula('(@prof)d10 + 3', { prof: 2 })).toBe('2d10 + 3');
    expect(describeFormula('d8', {})).toBe('1d8');
    expect(describeFormula('(@cast)d6', { cast: 0 })).toBe('0');
    expect(describeFormula('2d6kh1 + 1', {})).toBe('2d6kh1 + 1');
  });

  test('rollFormula suma dados y fijo, con texto canónico', () => {
    const roll = rollFormula('2d10 + 3', {}, fixedRng([4, 7]));
    expect(roll.dice).toEqual([
      { sides: 10, value: 4 },
      { sides: 10, value: 7 },
    ]);
    expect(roll.flat).toBe(3);
    expect(roll.total).toBe(14);
    expect(roll.text).toBe('2d10 + 3');
  });

  test('d8 equivale a 1d8 y las variables de dados se resuelven', () => {
    const d8 = rollFormula('d8', {}, fixedRng([5]));
    expect(d8.dice).toEqual([{ sides: 8, value: 5 }]);
    expect(d8.total).toBe(5);
    expect(d8.text).toBe('1d8');

    const patron = rollFormula('(@prof)d(@patronDie)', { prof: 2, patronDie: 8 }, fixedRng([3, 4]));
    expect(patron.dice).toEqual([
      { sides: 8, value: 3 },
      { sides: 8, value: 4 },
    ]);
    expect(patron.total).toBe(7);
    expect(patron.text).toBe('2d8');
  });

  test('cuenta de dados cero o negativa no tira dados', () => {
    const zero = rollFormula('(@cast)d6', { cast: 0 }, fixedRng([]));
    expect(zero.dice).toEqual([]);
    expect(zero.flat).toBe(0);
    expect(zero.total).toBe(0);
    expect(maxDice('(@cast)d6', { cast: 0 })).toBe(0);

    const negative = rollFormula('(-1)d6', {}, fixedRng([]));
    expect(negative.dice).toEqual([]);
    expect(negative.total).toBe(0);
  });

  test('kh1/kl1 marca los dados descartados y maxDice usa los conservados', () => {
    const high = rollFormula('2d20kh1 + 1', {}, fixedRng([5, 12]));
    expect(high.dice[0]).toEqual({ sides: 20, value: 5, dropped: true });
    expect(high.dice[1]).toEqual({ sides: 20, value: 12 });
    expect(high.total).toBe(13);
    expect(maxDice('2d20kh1 + 1', {})).toBe(20);

    const low = rollFormula('2d6kl1', {}, fixedRng([5, 2]));
    expect(low.dice[0]).toEqual({ sides: 6, value: 5, dropped: true });
    expect(low.dice[1]).toEqual({ sides: 6, value: 2 });
    expect(low.total).toBe(2);
    expect(maxDice('2d6kl1', {})).toBe(6);
  });

  test('maxDice suma caras máximas sin incluir el fijo', () => {
    expect(maxDice('2d10 + 3', {})).toBe(20);
    expect(maxDice('2d6 + 1d4 + 3', {})).toBe(16);
    expect(maxDice('(@prof)d8 + 2', { prof: 3 })).toBe(24);
    expect(maxDice('5', {})).toBe(0);
  });

  test('fixedRng falla si faltan valores y webRng entrega valores válidos', () => {
    expect(() => rollFormula('1d6', {}, fixedRng([]))).toThrow(RuleError);
    const rng = webRng();
    for (let i = 0; i < 50; i++) {
      const value = rng.die(6);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(6);
    }
    expect(rng.die(1)).toBe(1);
  });

  test('rollFormula rechaza variables desconocidas', () => {
    expect(() => rollFormula('1d6 + @nope', {}, fixedRng([1]))).toThrow(RuleError);
    expect(() => describeFormula('@nope', {})).toThrow(RuleError);
    expect(() => maxDice('d@nope', {})).toThrow(RuleError);
  });
});
