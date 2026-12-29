import { describe, expect, test } from 'vitest';
import {
  capituloNivel,
  codigoValido,
  datosPartida,
  fechaRelativa,
  limpiarCodigo,
  listaNombres,
  nivelDePartida,
  turnLabel,
} from '../src/web/textos.ts';

describe('textos de páginas', () => {
  test('turnLabel distingue sala, preparación, turno y final', () => {
    expect(turnLabel({ status: 'lobby' })).toBe('En la sala');
    expect(turnLabel({ status: 'preparing' })).toBe('El DJ prepara la historia');
    expect(turnLabel({ status: 'playing', turn: { spotlight: 'gm', status: 'idle' } })).toBe('Turno del DJ');
    expect(turnLabel({ status: 'playing', turn: { spotlight: 'players', status: 'idle' } })).toBe(
      'Turno de los jugadores',
    );
    expect(turnLabel({ status: 'playing', turn: { spotlight: 'players', status: 'writing' } })).toBe(
      'El DJ está narrando',
    );
    expect(turnLabel({ status: 'finished' })).toBe('Partida terminada');
  });

  test('fechas relativas en español', () => {
    const ahora = new Date(2026, 4, 20, 12, 0, 0);
    expect(fechaRelativa(new Date(2026, 4, 20, 11, 59, 40), ahora)).toBe('hace un momento');
    expect(fechaRelativa(new Date(2026, 4, 20, 11, 0, 0), ahora)).toBe('hace 1 hora');
    expect(fechaRelativa(new Date(2026, 4, 20, 9, 0, 0), ahora)).toBe('hace 3 horas');
    expect(fechaRelativa(new Date(2026, 4, 19, 10, 0, 0), ahora)).toBe('ayer');
    expect(fechaRelativa(new Date(2026, 4, 16, 12, 0, 0), ahora)).toBe('hace 4 días');
    expect(fechaRelativa(new Date(2026, 0, 3, 12, 0, 0), ahora)).toBe('3 ene');
    expect(fechaRelativa(new Date(2025, 11, 31, 12, 0, 0), ahora)).toBe('31 dic 2025');
    expect(fechaRelativa('no es una fecha', ahora)).toBe('');
  });

  test('listas de nombres con y para dos o más', () => {
    expect(listaNombres([])).toBe('');
    expect(listaNombres(['Ana'])).toBe('Ana');
    expect(listaNombres(['Ana', 'Beto'])).toBe('Ana y Beto');
    expect(listaNombres(['Ana', 'Beto', 'Caro'])).toBe('Ana, Beto y Caro');
    expect(listaNombres(['Ana', null, 'Caro'])).toBe('Ana y Caro');
  });

  test('códigos, capítulos y nivel de grupo', () => {
    expect(limpiarCodigo('ab-12 cd34')).toBe('ABCD');
    expect(limpiarCodigo('abcdefgh')).toBe('ABCDEF');
    expect(codigoValido('ABCDEF')).toBe(true);
    expect(codigoValido('ABC12F')).toBe(false);
    expect(capituloNivel(2, 3)).toBe('Capítulo 2, nivel 3');
    expect(datosPartida({ number: 2, title: 'La marea que sube' }, 1, 'Turno de los jugadores')).toBe(
      'Capítulo 2, La marea que sube. Nivel 1. Turno de los jugadores.',
    );
    expect(datosPartida({ number: 1, title: '' }, 2, 'En la sala')).toBe('Capítulo 1. Nivel 2. En la sala.');
    expect(nivelDePartida([])).toBe(1);
    expect(
      nivelDePartida([
        { character: { level: 2 } },
        { character: { level: 4 } },
        { character: {} },
      ]),
    ).toBe(4);
  });
});
