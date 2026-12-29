import { describe, expect, test } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Carta } from '../src/web/kit/Carta.tsx';
import { Casillas } from '../src/web/kit/Casillas.tsx';

describe('carta de papel', () => {
  test('pinta el artículo como papel y suma la marca de agua del dominio', () => {
    const html = renderToStaticMarkup(
      createElement(Carta, {
        nombre: 'Torbellino',
        nombreEn: 'Whirlwind',
        dominio: 'arcana',
        nivel: 1,
        recuperar: 1,
        tipo: 'spell',
        texto: 'Empuja a todos.',
      }),
    );
    expect(html).toContain('<article class="carta papel"');
    expect(html).toContain('carta__banda');
    expect(html).toContain('Nivel 1, costo de recuperar 1');
    expect(html).toContain('carta__marca');
    expect((html.match(/<svg/g) ?? []).length).toBe(2);
    expect((html.match(/aria-hidden="true"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe('casillas como esmalte engastado', () => {
  test('solo los corazones de los PV disponibles llevan relleno, brillo y canto', () => {
    const html = renderToStaticMarkup(createElement(Casillas, { tipo: 'pv', total: 6, marcadas: 2 }));
    expect(html).toContain('aria-label="4 de 6 puntos de vida disponibles"');
    expect((html.match(/<svg/g) ?? []).length).toBe(6);
    expect((html.match(/casillas__figura--llena/g) ?? []).length).toBe(4);
    expect((html.match(/casillas__brillo/g) ?? []).length).toBe(4);
    expect((html.match(/casillas__canto/g) ?? []).length).toBe(4);
    const formas = [...html.matchAll(/<path [^>]*d="([^"]+)"/g)].map((marca) => marca[1]);
    expect(formas).toHaveLength(14);
    expect(new Set(formas).size).toBe(1);
    expect(formas[0]).toMatch(/^M8 17 C.+ 8 6 C.+ 8 17 Z$/);
    expect(html.match(/class="casillas__figura"/g)).toHaveLength(2);
  });

  test('cada recurso conserva su forma y la compacta usa figura y número', () => {
    const estres = renderToStaticMarkup(createElement(Casillas, { tipo: 'estres', total: 6, marcadas: 2 }));
    expect(estres).toContain('d="M8 2 L15 18 L1 18 Z"');
    expect((estres.match(/<svg/g) ?? []).length).toBe(6);
    const compacta = renderToStaticMarkup(
      createElement(Casillas, { tipo: 'esperanza', total: 12, marcadas: 5, compacta: true }),
    );
    expect(compacta).toContain('aria-label="5 de 12 puntos de esperanza disponibles"');
    expect(compacta).toContain('5/12');
    expect((compacta.match(/<svg/g) ?? []).length).toBe(1);
    expect(compacta).toContain('casillas__brillo');
    expect(compacta).toContain('casillas__canto');
  });
});
