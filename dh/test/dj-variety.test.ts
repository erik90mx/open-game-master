import { describe, expect, test } from 'vitest';
import { repeated } from '../src/gm/variety.ts';

describe('variedad del DJ', () => {
  test('detecta frases repetidas sin acentos, mayúsculas ni signos', () => {
    const phrases = repeated(
      [
        'Mira la puerta con calma.',
        'Mira la puerta, otra vez.',
        'mirá la puerta por favor.',
      ],
      [],
    );
    expect(phrases.some((phrase) => phrase.toLowerCase().includes('puerta'))).toBe(true);
    expect(phrases.some((phrase) => phrase.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('mira la puerta'))).toBe(true);
    expect(phrases[0]).toContain('mirá');
  });

  test('descarta nombres propios de ignore', () => {
    const phrases = repeated(
      [
        'Kael cruza el puente',
        'Kael cruza el puente',
        'Kael cruza el puente',
      ],
      ['Kael'],
    );
    expect(phrases.every((phrase) => !phrase.includes('Kael'))).toBe(true);
    expect(phrases.some((phrase) => phrase.includes('cruza el puente'))).toBe(true);
  });

  test('detecta un arranque repetido en tres de las últimas seis', () => {
    const phrases = repeated(
      [
        'El faro arde esta noche',
        'El faro se apaga despacio',
        'El faro calla entre olas',
        'Algo distinto pasa aquí',
        'Otra cosa distinta ocurre',
        'Nada parecido sucede hoy',
      ],
      [],
    );
    expect(phrases).toContain('El faro');
  });

  test('si una frase contiene a otra, devuelve la más larga', () => {
    const phrases = repeated(
      [
        'Siempre mira la puerta antes de hablar',
        'Siempre mira la puerta antes de hablar',
        'Siempre mira la puerta antes de hablar',
      ],
      [],
    );
    expect(phrases[0]).toBe('Siempre mira la puerta antes de hablar');
    expect(phrases).not.toContain('mira la puerta');
  });
});
