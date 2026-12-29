import { describe, expect, test } from 'vitest';
import type { EventData, Message } from '../src/shared/types.ts';
import { juntaNotas } from '../src/web/table/cronica-notas.ts';

function mensaje(
  seq: number,
  kind: Message['kind'],
  data: Message['data'] = null,
  text = `mensaje ${seq}`,
): Message {
  return {
    id: `m${seq}`,
    seq,
    kind,
    userId: null,
    characterId: null,
    text,
    data,
    at: '2026-01-01T00:00:00.000Z',
  };
}

function evento(seq: number, icon: EventData['icon'], lines: string[]): Message {
  return mensaje(seq, 'event', { type: 'event', icon, lines }, lines.join(' '));
}

function nota(seq: number, titulo: string): Message {
  return evento(seq, 'journal', [`Nota: ${titulo}`]);
}

describe('juntaNotas', () => {
  test('una sola nota se queda igual', () => {
    const original = [nota(1, 'Tabernero')];
    const resultado = juntaNotas(original);
    expect(resultado).toBe(original);
    expect(resultado[0]).toBe(original[0]);
  });

  test('varias notas seguidas se juntan en una sola línea', () => {
    const original = [
      nota(1, 'Tabernero'),
      nota(2, 'Faro, viejo'),
      nota(3, 'Llave de bronce'),
    ];
    const copia = structuredClone(original);
    const resultado = juntaNotas(original);

    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({
      id: 'm1',
      seq: 3,
      kind: 'event',
      data: { type: 'event', icon: 'journal', lines: ['Notas: Tabernero; Faro, viejo; Llave de bronce'] },
    });
    expect(original).toEqual(copia);
  });

  test('un título repetido sale una sola vez', () => {
    const resultado = juntaNotas([
      nota(1, 'Tabernero'),
      nota(2, 'Faro'),
      nota(3, 'Tabernero'),
    ]);

    expect(resultado).toHaveLength(1);
    expect(resultado[0]!.data).toMatchObject({
      lines: ['Notas: Tabernero; Faro'],
    });
    expect(resultado[0]!.id).toBe('m1');
    expect(resultado[0]!.seq).toBe(3);
  });

  test('un mensaje del DJ corta la tanda', () => {
    const dj = mensaje(3, 'gm', null, 'La puerta se cierra.');
    const resultado = juntaNotas([
      nota(1, 'A'),
      nota(2, 'B'),
      dj,
      nota(4, 'C'),
      nota(5, 'D'),
    ]);

    expect(resultado).toHaveLength(3);
    expect(resultado[0]!.data).toMatchObject({ lines: ['Notas: A; B'] });
    expect(resultado[0]!.id).toBe('m1');
    expect(resultado[0]!.seq).toBe(2);
    expect(resultado[1]).toBe(dj);
    expect(resultado[2]!.data).toMatchObject({ lines: ['Notas: C; D'] });
    expect(resultado[2]!.id).toBe('m4');
    expect(resultado[2]!.seq).toBe(5);
  });

  test('un capítulo con el mismo icono no se junta y corta la tanda', () => {
    const antes = nota(1, 'Antes');
    const capitulo = evento(2, 'journal', ['Comienza el capítulo: La marea']);
    const despues = nota(3, 'Después');
    const resultado = juntaNotas([antes, capitulo, despues]);

    expect(resultado).toHaveLength(3);
    expect(resultado.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(resultado[0]).toBe(antes);
    expect(resultado[1]).toBe(capitulo);
    expect(resultado[2]).toBe(despues);
    expect(resultado[0]!.data).toMatchObject({ lines: ['Nota: Antes'] });
    expect(resultado[2]!.data).toMatchObject({ lines: ['Nota: Después'] });
  });

  test('sin notas que juntar devuelve el mismo arreglo', () => {
    const original = [
      mensaje(1, 'gm', null, 'Narración'),
      evento(2, 'journal', ['Comienza el capítulo: La marea']),
      evento(3, 'hp', ['Kael marca 2 PV']),
      mensaje(4, 'player', null, 'Voy con el herrero.'),
    ];
    const resultado = juntaNotas(original);
    expect(resultado).toBe(original);
    expect(resultado.every((m, i) => m === original[i])).toBe(true);
  });
});
