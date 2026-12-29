import { describe, expect, test } from 'vitest';
import type { DamageType } from '../src/shared/types.ts';
import {
  applyDefense,
  defenseOptions,
  reduceDamage,
  rollDamage,
  severityOf,
} from '../src/engine/damage.ts';
import { fixedRng } from '../src/engine/formula.ts';

const bothTypes: DamageType[] = ['physical', 'magical'];

function baseSheet() {
  return {
    armorMax: 4,
    armorSteps: 1,
    armorPerHit: 1,
    armorBlocked: [] as DamageType[],
    stressMax: 6,
    stressReduce: { minor: null, major: null, severe: null, any: null },
  };
}

describe('severidad y reducción de daño', () => {
  test('severityOf usa umbrales inclusivos y nada con daño 0', () => {
    expect(severityOf(0, 7, 12)).toBe(0);
    expect(severityOf(-2, 7, 12)).toBe(0);
    expect(severityOf(6, 7, 12)).toBe(1);
    expect(severityOf(7, 7, 12)).toBe(2);
    expect(severityOf(11, 7, 12)).toBe(2);
    expect(severityOf(12, 7, 12)).toBe(3);
    expect(severityOf(30, 7, 12)).toBe(3);
  });

  test('umbrales nulos: cualquier daño positivo es severidad 1', () => {
    expect(severityOf(0, null, null)).toBe(0);
    expect(severityOf(1, null, null)).toBe(1);
    expect(severityOf(100, null, null)).toBe(1);
  });

  test('inmunidad, resistencia al alza y reducción fija en orden', () => {
    const stats = {
      resist: { physical: 'immune' as const, magical: 'none' as const },
      reduce: { physical: 5, magical: 0 },
    };
    expect(reduceDamage(7, ['physical'], stats)).toBe(0);

    const resist = {
      resist: { physical: 'resist' as const, magical: 'none' as const },
      reduce: { physical: 2, magical: 0 },
    };
    expect(reduceDamage(7, ['physical'], resist)).toBe(2);
    expect(reduceDamage(6, ['physical'], resist)).toBe(1);
  });

  test('resistencia con impar redondea hacia arriba', () => {
    const stats = {
      resist: { physical: 'resist' as const, magical: 'none' as const },
      reduce: { physical: 0, magical: 0 },
    };
    expect(reduceDamage(7, ['physical'], stats)).toBe(4);
    expect(reduceDamage(5, ['physical'], stats)).toBe(3);
  });

  test('la reducción fija nunca deja daño negativo', () => {
    const stats = {
      resist: { physical: 'none' as const, magical: 'none' as const },
      reduce: { physical: 10, magical: 0 },
    };
    expect(reduceDamage(3, ['physical'], stats)).toBe(0);
  });

  test('dos tipos con resistencia a uno no reduce nada', () => {
    const stats = {
      resist: { physical: 'resist' as const, magical: 'none' as const },
      reduce: { physical: 0, magical: 0 },
    };
    expect(reduceDamage(7, bothTypes, stats)).toBe(7);
  });

  test('dos tipos exigen cubrir ambos para resistencia o inmunidad', () => {
    const bothResist = {
      resist: { physical: 'resist' as const, magical: 'resist' as const },
      reduce: { physical: 0, magical: 0 },
    };
    expect(reduceDamage(7, bothTypes, bothResist)).toBe(4);

    const bothImmune = {
      resist: { physical: 'immune' as const, magical: 'immune' as const },
      reduce: { physical: 0, magical: 0 },
    };
    expect(reduceDamage(7, bothTypes, bothImmune)).toBe(0);

    const oneImmune = {
      resist: { physical: 'immune' as const, magical: 'none' as const },
      reduce: { physical: 0, magical: 0 },
    };
    expect(reduceDamage(7, bothTypes, oneImmune)).toBe(7);

    const reducedBoth = {
      resist: { physical: 'none' as const, magical: 'none' as const },
      reduce: { physical: 2, magical: 4 },
    };
    expect(reduceDamage(10, bothTypes, reducedBoth)).toBe(8);

    const reducedOne = {
      resist: { physical: 'none' as const, magical: 'none' as const },
      reduce: { physical: 2, magical: 0 },
    };
    expect(reduceDamage(10, bothTypes, reducedOne)).toBe(10);
  });
});

describe('tirada de daño', () => {
  test('rollDamage suma dados y fijo sin crítico', () => {
    const damage = rollDamage(
      '(@prof)d10 + 3',
      { prof: 2 },
      { crit: false, types: ['physical'] },
      fixedRng([4, 7]),
    );
    expect(damage.text).toBe('2d10 + 3');
    expect(damage.dice).toEqual([
      { sides: 10, value: 4 },
      { sides: 10, value: 7 },
    ]);
    expect(damage.flat).toBe(3);
    expect(damage.critBonus).toBe(0);
    expect(damage.total).toBe(14);
    expect(damage.types).toEqual(['physical']);
  });

  test('el crítico suma el máximo de los dados, no del fijo', () => {
    const damage = rollDamage(
      '(@prof)d10 + 3',
      { prof: 2 },
      { crit: true, types: ['magical'] },
      fixedRng([4, 7]),
    );
    expect(damage.critBonus).toBe(20);
    expect(damage.total).toBe(14 + 20);
    expect(damage.flat).toBe(3);
  });

  test('lanzamiento con @cast 0 no tira dados ni suma crítico de dados', () => {
    const damage = rollDamage(
      '(@cast)d6',
      { cast: 0 },
      { crit: true, types: ['magical'] },
      fixedRng([]),
    );
    expect(damage.dice).toEqual([]);
    expect(damage.flat).toBe(0);
    expect(damage.critBonus).toBe(0);
    expect(damage.total).toBe(0);
    expect(damage.text).toBe('0');
  });
});

describe('opciones de defensa', () => {
  test('no ofrece nada si la gravedad ya es 0', () => {
    expect(
      defenseOptions({
        severity: 0,
        types: ['physical'],
        direct: false,
        sheet: baseSheet(),
        marks: { armor: 0, stress: 0 },
      }),
    ).toEqual([]);
  });

  test('ofrece armadura si quedan ranuras y no es daño directo', () => {
    const options = defenseOptions({
      severity: 2,
      types: ['physical'],
      direct: false,
      sheet: baseSheet(),
      marks: { armor: 3, stress: 0 },
    });
    expect(options).toHaveLength(1);
    expect(options[0]).toEqual({
      id: 'armor',
      label: 'Armadura',
      cost: { res: 'armor', amount: 1 },
      steps: 1,
      max: 1,
    });
  });

  test('no ofrece armadura si no quedan ranuras o es directo', () => {
    expect(
      defenseOptions({
        severity: 2,
        types: ['physical'],
        direct: false,
        sheet: baseSheet(),
        marks: { armor: 4, stress: 0 },
      }),
    ).toEqual([]);
    expect(
      defenseOptions({
        severity: 2,
        types: ['physical'],
        direct: true,
        sheet: baseSheet(),
        marks: { armor: 0, stress: 0 },
      }),
    ).toEqual([]);
  });

  test('respeta armorBlocked, pero con dos tipos basta que uno no esté bloqueado', () => {
    const sheet = { ...baseSheet(), armorBlocked: ['magical'] as DamageType[] };
    expect(
      defenseOptions({
        severity: 2,
        types: ['magical'],
        direct: false,
        sheet,
        marks: { armor: 0, stress: 0 },
      }),
    ).toEqual([]);
    const mixed = defenseOptions({
      severity: 2,
      types: bothTypes,
      direct: false,
      sheet,
      marks: { armor: 0, stress: 0 },
    });
    expect(mixed.map((option) => option.id)).toEqual(['armor']);
  });

  test('aplica armorSteps y armorPerHit', () => {
    const sheet = {
      ...baseSheet(),
      armorMax: 5,
      armorSteps: 2,
      armorPerHit: 2,
    };
    const options = defenseOptions({
      severity: 3,
      types: ['physical'],
      direct: false,
      sheet,
      marks: { armor: 3, stress: 0 },
    });
    expect(options[0]).toMatchObject({ id: 'armor', steps: 2, max: 2 });
  });

  test('ofrece Estrés según stressReduce y la gravedad', () => {
    const sheet = {
      ...baseSheet(),
      stressReduce: { minor: 2, major: null, severe: null, any: null },
    };
    const minor = defenseOptions({
      severity: 1,
      types: ['physical'],
      direct: true,
      sheet,
      marks: { armor: 0, stress: 0 },
    });
    expect(minor).toEqual([
      {
        id: 'stress',
        label: 'Estrés',
        cost: { res: 'stress', amount: 2 },
        steps: 1,
        max: 1,
      },
    ]);
    const noStress = defenseOptions({
      severity: 2,
      types: ['physical'],
      direct: false,
      sheet,
      marks: { armor: 4, stress: 0 },
    });
    expect(noStress).toEqual([]);

    const anySheet = {
      ...baseSheet(),
      stressReduce: { minor: null, major: null, severe: null, any: 1 },
    };
    const anyOptions = defenseOptions({
      severity: 3,
      types: ['physical'],
      direct: false,
      sheet: anySheet,
      marks: { armor: 0, stress: 5 },
    });
    expect(anyOptions.find((option) => option.id === 'stress')?.cost.amount).toBe(1);
  });

  test('un costo voluntario de Estrés no se ofrece si no cabe completo', () => {
    const sheet = {
      ...baseSheet(),
      stressReduce: { minor: null, major: null, severe: 2, any: null },
    };
    const options = defenseOptions({
      severity: 3,
      types: ['physical'],
      direct: false,
      sheet,
      marks: { armor: 4, stress: 5 },
    });
    expect(options).toEqual([]);
  });

  test('applyDefense suma pasos elegidos y pasos gratuitos', () => {
    expect(applyDefense(3, [{ steps: 1 }], 0)).toBe(2);
    expect(applyDefense(3, [{ steps: 1 }, { steps: 1 }], 0)).toBe(1);
    expect(applyDefense(2, [{ steps: 1 }], 1)).toBe(0);
    expect(applyDefense(1, [], 2)).toBe(0);
    expect(applyDefense(0, [{ steps: 2 }], 0)).toBe(0);
  });
});
