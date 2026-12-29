import { describe, expect, test } from 'vitest';
import type { DualityOutcome, Message, RollData } from '../src/shared/types.ts';
import { unirMensajes, normalizarMensajes } from '../src/web/store/merge.ts';
import { luzDeMesa, colorDeTirada } from '../src/web/table/Cronica.tsx';
import {
  borrarBorrador,
  guardarBorrador,
  leerBorrador,
  mensajeNuevoEnCronica,
  type BorradorAlmacen,
} from '../src/web/table/Caja.tsx';

function mensaje(seq: number, kind: Message['kind'], extra: Partial<Message> = {}): Message {
  return {
    id: `m${seq}`,
    seq,
    kind,
    userId: null,
    characterId: null,
    text: `mensaje ${seq}`,
    data: null,
    at: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function tirada(seq: number, outcome: DualityOutcome): Message {
  const data: RollData = {
    type: 'duality',
    characterId: 'p1',
    kind: 'action',
    trait: 'agility',
    why: 'Probar',
    hope: 5,
    fear: 4,
    hopeDie: 12,
    fearDie: 12,
    extra: null,
    parts: [],
    total: 13,
    difficulty: 12,
    outcome,
    targets: [],
    damage: null,
    lines: [],
  };
  return mensaje(seq, 'roll', { data });
}

function gmRoll(seq: number): Message {
  return mensaje(seq, 'roll', {
    data: {
      type: 'gm',
      attackerId: 'a1',
      attacker: 'Bandido',
      action: 'Cuchillo',
      dice: [12],
      d20: 12,
      bonus: 3,
      total: 15,
      targets: [],
      crit: false,
      damage: null,
      lines: [],
    },
  });
}

describe('luz de la mesa', () => {
  test('dorado tras Esperanza y violeta tras Miedo, mensaje por mensaje', () => {
    const lista = [
      mensaje(1, 'gm'),
      tirada(2, 'successHope'),
      mensaje(3, 'gm'),
      tirada(4, 'failHope'),
      mensaje(5, 'player'),
      tirada(6, 'successFear'),
      mensaje(7, 'gm'),
      tirada(8, 'failFear'),
      mensaje(9, 'gm'),
      tirada(10, 'crit'),
      mensaje(11, 'gm'),
    ];
    expect(lista.map((_, i) => luzDeMesa(lista.slice(0, i + 1)))).toEqual([
      'neutro',
      'esperanza',
      'esperanza',
      'esperanza',
      'esperanza',
      'miedo',
      'miedo',
      'miedo',
      'miedo',
      'esperanza',
      'esperanza',
    ]);
  });

  test('las reacciones sin Esperanza ni Miedo conservan el color y una tirada del DJ es Miedo', () => {
    const lista = [
      tirada(1, 'successHope'),
      mensaje(2, 'gm'),
      tirada(3, 'success'),
      tirada(4, 'fail'),
      mensaje(5, 'gm'),
      gmRoll(6),
      mensaje(7, 'gm'),
    ];
    expect(lista.map((_, i) => luzDeMesa(lista.slice(0, i + 1)))).toEqual([
      'esperanza',
      'esperanza',
      'esperanza',
      'esperanza',
      'esperanza',
      'miedo',
      'miedo',
    ]);
    expect(colorDeTirada(tirada(3, 'success').data)).toBeNull();
    expect(colorDeTirada(mensaje(3, 'gm').data)).toBeNull();
  });
});

describe('unión de mensajes viejos y nuevos', () => {
  test('ordena por seq, quita repetidos y deja ganar los actuales', () => {
    const actuales = [
      mensaje(5, 'gm', { text: 'nuevo 5' }),
      mensaje(6, 'player', { text: 'nuevo 6' }),
    ];
    const viejos = [
      mensaje(1, 'gm'),
      mensaje(2, 'player'),
      mensaje(3, 'gm'),
      mensaje(5, 'gm', { id: 'm5-viejo', text: 'viejo 5' }),
    ];
    const union = unirMensajes(actuales, viejos);
    expect(union.map((entrada) => entrada.seq)).toEqual([1, 2, 3, 5, 6]);
    expect(union.find((entrada) => entrada.seq === 5)?.text).toBe('nuevo 5');

    const repetidos = normalizarMensajes([...actuales, mensaje(5, 'gm', { id: 'otro', text: 'repetido' })]);
    expect(repetidos.map((entrada) => entrada.seq)).toEqual([5, 6]);
  });

  test('también quita el mismo id si llegó con otra secuencia', () => {
    const actuales = [mensaje(7, 'gm', { id: 'comun', text: 'actual' })];
    const viejos = [mensaje(2, 'gm', { id: 'comun', text: 'viejo' })];
    const union = unirMensajes(actuales, viejos);
    expect(union).toHaveLength(1);
    expect(union[0]!.seq).toBe(7);
    expect(union[0]!.text).toBe('actual');
  });
});

describe('caja y mensaje ya en la crónica', () => {
  test('solo un mensaje mío, con ese texto y secuencia posterior confirma el envío', () => {
    const viejo = mensaje(1, 'player', { text: 'Continúa', userId: 'ana' });
    const ajeno = mensaje(2, 'player', { text: 'Continúa', userId: 'beto' });
    const nuevo = mensaje(2, 'player', { text: 'Continúa', userId: 'ana' });
    const otroTexto = mensaje(2, 'player', { text: 'Otra cosa', userId: 'ana' });
    const envio = { texto: 'Continúa', seqPrevio: 1, userId: 'ana' };
    expect(mensajeNuevoEnCronica([viejo], envio)).toBe(false);
    expect(mensajeNuevoEnCronica([viejo, ajeno], envio)).toBe(false);
    expect(mensajeNuevoEnCronica([viejo, otroTexto], envio)).toBe(false);
    expect(mensajeNuevoEnCronica([viejo, nuevo], envio)).toBe(true);
    expect(mensajeNuevoEnCronica([viejo, mensaje(2, 'aside', { text: 'Continúa', userId: 'ana' })], envio)).toBe(true);
    expect(mensajeNuevoEnCronica([viejo, nuevo], { texto: 'Continúa', seqPrevio: 2, userId: 'ana' })).toBe(false);
    expect(mensajeNuevoEnCronica([viejo, nuevo], { texto: 'Continúa', seqPrevio: 0, userId: null })).toBe(false);
  });
});

describe('borrador de la caja', () => {
  test('se guarda por partida, sobrevive y se borra al enviar', () => {
    const datos = new Map<string, string>();
    const almacen: BorradorAlmacen = {
      getItem: (clave) => datos.get(clave) ?? null,
      setItem: (clave, valor) => {
        datos.set(clave, valor);
      },
      removeItem: (clave) => {
        datos.delete(clave);
      },
    };
    expect(leerBorrador('mesa-a', almacen)).toBe('');
    guardarBorrador('mesa-a', 'Empujo la puerta.', almacen);
    guardarBorrador('mesa-b', 'Miro atrás.', almacen);
    expect(leerBorrador('mesa-a', almacen)).toBe('Empujo la puerta.');
    expect(leerBorrador('mesa-b', almacen)).toBe('Miro atrás.');
    guardarBorrador('mesa-a', '', almacen);
    expect(leerBorrador('mesa-a', almacen)).toBe('');
    expect(leerBorrador('mesa-b', almacen)).toBe('Miro atrás.');
    borrarBorrador('mesa-b', almacen);
    expect(leerBorrador('mesa-b', almacen)).toBe('');
  });
});
