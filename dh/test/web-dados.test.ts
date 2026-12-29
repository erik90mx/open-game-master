import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { GmRollData, Message, RollData } from '../src/shared/types.ts';
import { MensajeCronica, luzDeMesa } from '../src/web/table/Cronica.tsx';
import {
  DJ,
  ESPERANZA,
  MIEDO,
  aterrizar,
  despegar,
  enElAire,
  tirada3d,
  useEnElAire,
} from '../src/web/table/tirada3d.ts';

function mensaje(seq: number, data: Message['data'], extra: Partial<Message> = {}): Message {
  return {
    id: `m${seq}`,
    seq,
    kind: 'roll',
    userId: null,
    characterId: null,
    text: `tirada ${seq}`,
    data,
    at: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function dual(overrides: Partial<RollData> = {}): RollData {
  return {
    type: 'duality',
    characterId: 'p1',
    kind: 'action',
    trait: 'agility',
    why: 'Saltar',
    hope: 9,
    fear: 4,
    hopeDie: 12,
    fearDie: 12,
    extra: null,
    parts: [],
    total: 15,
    difficulty: 12,
    outcome: 'successHope',
    targets: [],
    damage: null,
    lines: [],
    ...overrides,
  };
}

function gm(overrides: Partial<GmRollData> = {}): GmRollData {
  return {
    type: 'gm',
    attackerId: 'a1',
    attacker: 'Bandido',
    action: 'Cuchillo',
    dice: [18, 4],
    d20: 18,
    bonus: 3,
    total: 21,
    targets: [],
    crit: false,
    damage: null,
    lines: [],
    ...overrides,
  };
}

function VistaAire() {
  const ids = useEnElAire();
  return createElement('span', null, [...ids].join(','));
}

afterEach(() => {
  aterrizar(Number.MAX_SAFE_INTEGER);
  vi.useRealTimers();
});

describe('tirada3d', () => {
  test('duality sin extra: dos términos y aspectos de Esperanza y Miedo', () => {
    const salida = tirada3d(mensaje(7, dual()));
    expect(salida).not.toBeNull();
    expect(salida?.seq).toBe(7);
    expect(salida?.source).toBe('digital');
    expect(salida?.roll).toEqual({
      id: 'm7',
      kind: 'ability_check',
      visibility: 'public',
      attacker: null,
      total: 15,
      breakdown: {
        terms: [
          { kind: 'dice', sides: 12, dice: [{ sides: 12, value: 9, kept: true }] },
          { kind: 'dice', sides: 12, dice: [{ sides: 12, value: 4, kept: true }] },
        ],
      },
    });
    expect(salida?.looks).toEqual([ESPERANZA, MIEDO]);
  });

  test('duality con extra: d6 con aspecto null y términos en orden', () => {
    const salida = tirada3d(
      mensaje(8, dual({ extra: { kind: 'advantage', value: 5 }, total: 18 })),
    );
    expect(salida?.roll.breakdown?.terms).toEqual([
      { kind: 'dice', sides: 12, dice: [{ sides: 12, value: 9, kept: true }] },
      { kind: 'dice', sides: 12, dice: [{ sides: 12, value: 4, kept: true }] },
      { kind: 'dice', sides: 6, dice: [{ sides: 6, value: 5, kept: true }] },
    ]);
    expect(salida?.looks).toEqual([ESPERANZA, MIEDO, null]);
    expect(salida?.roll.total).toBe(18);
  });

  test('gm con dos d20: un término con todos los dados, kept en el d20 y aspecto DJ por dado', () => {
    const salida = tirada3d(mensaje(9, gm()));
    expect(salida?.roll.breakdown?.terms).toEqual([
      {
        kind: 'dice',
        sides: 20,
        dice: [
          { sides: 20, value: 18, kept: true },
          { sides: 20, value: 4, kept: false },
        ],
      },
    ]);
    expect(salida?.looks).toEqual([DJ, DJ]);
    expect(salida?.roll.total).toBe(21);
    expect(salida?.roll.id).toBe('m9');
  });

  test('mensajes que no son tiradas devuelven null', () => {
    expect(tirada3d(mensaje(10, null, { kind: 'gm' }))).toBeNull();
    expect(tirada3d(mensaje(11, dual(), { kind: 'player' }))).toBeNull();
  });
});

describe('dados en el aire', () => {
  test('conserva el orden de despegue y libera solo las tiradas anteriores o iguales', () => {
    despegar('a', 2);
    despegar('b', 5);
    despegar('c', 8);
    expect(enElAire('a')).toBe(true);
    expect(enElAire('b')).toBe(true);
    expect(enElAire('c')).toBe(true);
    expect(renderToStaticMarkup(createElement(VistaAire))).toContain('a,b,c');

    aterrizar(5);
    expect(enElAire('a')).toBe(false);
    expect(enElAire('b')).toBe(false);
    expect(enElAire('c')).toBe(true);
    expect(renderToStaticMarkup(createElement(VistaAire))).toContain('c');
  });

  test('cada despegue caduca solo a los 15 s con reloj falso', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    despegar('a', 1);
    vi.advanceTimersByTime(10_000);
    despegar('b', 2);
    vi.advanceTimersByTime(4_999);
    expect(enElAire('a')).toBe(true);
    expect(enElAire('b')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(enElAire('a')).toBe(false);
    expect(enElAire('b')).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(enElAire('b')).toBe(false);
  });
});

describe('crónica mientras los dados vuelan', () => {
  test('la tirada en el aire no cambia la luz ni muestra números hasta que cae', () => {
    const tirada = mensaje(4, dual(), { id: 'vuela', text: 'Kael: éxito con Esperanza (15)' });
    despegar(tirada.id, tirada.seq);
    expect(luzDeMesa([tirada])).toBe('neutro');
    const html = renderToStaticMarkup(
      createElement(MensajeCronica, {
        mensaje: tirada,
        view: null,
      }),
    );
    expect(html).toContain('Los dados ruedan…');
    expect(html).not.toContain('éxito con Esperanza');
    expect(html).not.toContain('15');

    aterrizar(tirada.seq);
    expect(luzDeMesa([tirada])).toBe('esperanza');
  });

  test('una tirada del DJ en el aire tampoco tiñe de Miedo', () => {
    const tirada = mensaje(5, gm(), { id: 'gm-vuela' });
    despegar(tirada.id, tirada.seq);
    expect(luzDeMesa([tirada])).toBe('neutro');
    aterrizar(tirada.seq);
    expect(luzDeMesa([tirada])).toBe('miedo');
  });
});
