import { describe, expect, test } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BosquePintado } from '../src/web/kit/BosquePintado.tsx';
import { Encabezado } from '../src/web/kit/Encabezado.tsx';
import Inicio from '../src/web/pages/Inicio.tsx';

describe('BosquePintado', () => {
  test('alto pinta la pintura y seis luciérnagas', () => {
    const html = renderToStaticMarkup(createElement(BosquePintado, { variante: 'alto' }));
    expect(html).toContain('<div class="bosque bosque--alto" aria-hidden="true">');
    expect(html).toContain('<i class="bosque__pintura"></i>');
    expect((html.match(/class="bosque__luz"/g) ?? []).length).toBe(6);
  });

  test('franja pinta solo la pintura', () => {
    const html = renderToStaticMarkup(createElement(BosquePintado, { variante: 'franja' }));
    expect(html).toContain('<div class="bosque bosque--franja" aria-hidden="true">');
    expect(html).toContain('<i class="bosque__pintura"></i>');
    expect(html).not.toContain('bosque__luz');
  });
});

describe('Encabezado', () => {
  test('abre con la franja del bosque y conserva título, subtítulo y foco', () => {
    const html = renderToStaticMarkup(
      createElement(Encabezado, { titulo: 'Personajes', subtitulo: 'Tus héroes', volver: '/personajes' }),
    );
    expect(html).toContain('<header class="encabezado"><div class="bosque bosque--franja" aria-hidden="true">');
    expect(html).toContain('<h1 class="encabezado__titulo" tabindex="-1">Personajes</h1>');
    expect(html).toContain('<div class="encabezado__subtitulo">Tus héroes</div>');
    expect(html.indexOf('bosque--franja')).toBeLessThan(html.indexOf('encabezado__fila'));
  });
});

describe('Inicio', () => {
  test('empieza con el bosque alto, el selector y solo el nombre, en h1 enfocable', () => {
    const html = renderToStaticMarkup(createElement(Inicio));
    expect(html.startsWith('<div class="inicio"><div class="bosque bosque--alto"')).toBe(true);
    expect(html).toContain('class="inicio__arriba"');
    expect(html).toContain('selector-juego inicio__selector');
    expect(html).toContain('<header class="inicio__nombre"><h1 tabindex="-1">Mesa DH</h1></header>');
    expect(html).not.toContain('Daggerheart');
    expect(html.indexOf('bosque--alto')).toBeLessThan(html.indexOf('inicio__arriba'));
    expect(html.indexOf('inicio__arriba')).toBeLessThan(html.indexOf('inicio__nombre'));
  });
});
