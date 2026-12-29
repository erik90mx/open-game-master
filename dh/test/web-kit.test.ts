import { afterEach, describe, expect, test } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Enlace, coincideRuta, go, normalizarRuta, urlDe } from '../src/web/router.ts';
import { Casillas } from '../src/web/kit/Casillas.tsx';
import { Dado, geometriaDado } from '../src/web/kit/Dado.tsx';
import { Hoja } from '../src/web/kit/Hoja.tsx';
import { Texto } from '../src/web/kit/Texto.tsx';

const ventanaOriginal = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (ventanaOriginal === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = ventanaOriginal;
  }
});

describe('router', () => {
  test('normaliza rutas y arma URLs bajo /dh', () => {
    expect(normalizarRuta('/reglas')).toBe('/reglas');
    expect(normalizarRuta('/dh/reglas/')).toBe('/reglas');
    expect(normalizarRuta('/dh')).toBe('/');
    expect(normalizarRuta('/dh/')).toBe('/');
    expect(urlDe('/')).toBe('/dh/');
    expect(urlDe('/nueva')).toBe('/dh/nueva');
    expect(urlDe('/dh/reglas')).toBe('/dh/reglas');
    expect(coincideRuta('/personajes/:id', '/personajes/abc')).toEqual({ id: 'abc' });
    expect(coincideRuta('/personajes/nuevo', '/personajes/nuevo')).toEqual({});
    expect(coincideRuta('/personajes/:id', '/personajes')).toBeNull();
  });

  test('Enlace respeta las rutas con historial y deja pasar modificadores', () => {
    const html = renderToStaticMarkup(createElement(Enlace, { to: '/reglas' }, 'Reglas'));
    expect(html).toContain('href="/dh/reglas"');
    expect(html).toContain('>Reglas</a>');
    const externo = renderToStaticMarkup(createElement(Enlace, { to: 'https://ejemplo.mx/x' }, 'Fuera'));
    expect(externo).toContain('href="https://ejemplo.mx/x"');
  });

  test('go usa pushState, replaceState y recuerda la posición', () => {
    const empujadas: string[] = [];
    const reemplazadas: string[] = [];
    const desplazamientos: Array<[number, number]> = [];
    const ventanaFalsa = {
      location: { pathname: '/dh/', assign: () => undefined },
      history: {
        scrollRestoration: 'auto',
        pushState: (_estado: unknown, _titulo: string, url: string) => {
          empujadas.push(url);
          ventanaFalsa.location.pathname = url;
        },
        replaceState: (_estado: unknown, _titulo: string, url: string) => {
          reemplazadas.push(url);
          ventanaFalsa.location.pathname = url;
        },
      },
      scrollY: 240,
      scrollTo: (x: number, y: number) => {
        desplazamientos.push([x, y]);
      },
      addEventListener: () => undefined,
      matchMedia: () => ({ matches: false }),
    };
    (globalThis as { window?: unknown }).window = ventanaFalsa;

    go('/reglas');
    expect(empujadas).toEqual(['/dh/reglas']);
    go('/reglas', { replace: true });
    expect(reemplazadas).toEqual(['/dh/reglas']);
    expect(desplazamientos.length).toBeGreaterThan(0);
  });
});

describe('Texto', () => {
  test('convierte marcado ligero en elementos de React', () => {
    const html = renderToStaticMarkup(
      createElement(Texto, {
        texto:
          'Hola **mundo** y *cursiva*.\n\n' +
          'Una lista:\n\n' +
          '- primero\n' +
          '- segundo con **fuerza**\n\n' +
          '—Diálogo con *matiz*.',
      }),
    );
    expect(html).toContain('<strong>mundo</strong>');
    expect(html).toContain('<em>cursiva</em>');
    expect(html).toContain('<ul class="texto__lista">');
    expect(html).toContain('<li>primero</li>');
    expect(html).toContain('<li>segundo con <strong>fuerza</strong></li>');
    expect(html).toContain('texto__dialogo');
  });

  test('nunca interpreta HTML aunque la entrada sea maliciosa', () => {
    const malo =
      '<script>alert("x")</script><img src=x onerror="alert(1)"><b>no</b> ' +
      '**<svg onload=alert(1)>** *<iframe src="javascript:alert(1)">*';
    const html = renderToStaticMarkup(createElement(Texto, { texto: malo }));
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  });

  test('tolera asteriscos sueltos y texto vacío', () => {
    expect(() => renderToStaticMarkup(createElement(Texto, { texto: '**sin cierre y *otro' }))).not.toThrow();
    expect(renderToStaticMarkup(createElement(Texto, { texto: '****' }))).toContain('****');
    expect(renderToStaticMarkup(createElement(Texto, { texto: '   ' }))).toBe('');
  });
});

describe('Dado', () => {
  test('contorno decágono regular, central 0.618 y caras que cubren el contorno', () => {
    const tam = 100;
    const geo = geometriaDado(tam);
    const centro = geo.centro;
    expect(geo.caras).toHaveLength(6);
    expect(geo.central).toHaveLength(5);
    expect(geo.alrededor).toHaveLength(5);
    expect(geo.contorno).toHaveLength(10);

    const radiosContorno = geo.contorno.map((p) => Math.hypot(p.x - centro.x, p.y - centro.y));
    const radioContorno = radiosContorno[0]!;
    for (const radio of radiosContorno) expect(radio).toBeCloseTo(radioContorno, 6);
    for (let k = 0; k < 10; k += 1) {
      const actual = geo.contorno[k]!;
      const angulo = Math.atan2(actual.y - centro.y, actual.x - centro.x);
      const esperado = -Math.PI / 2 + (k * Math.PI) / 5;
      const diferencia = Math.atan2(Math.sin(angulo - esperado), Math.cos(angulo - esperado));
      expect(diferencia).toBeCloseTo(0, 6);
    }

    const radiosCentral = geo.central.map((p) => Math.hypot(p.x - centro.x, p.y - centro.y));
    for (const radio of radiosCentral) expect(radio / radioContorno).toBeCloseTo(0.618, 6);

    const todos = geo.caras.flat();
    for (const punto of [...todos, ...geo.contorno]) {
      expect(punto.x).toBeGreaterThanOrEqual(0);
      expect(punto.x).toBeLessThanOrEqual(tam);
      expect(punto.y).toBeGreaterThanOrEqual(0);
      expect(punto.y).toBeLessThanOrEqual(tam);
    }

    const area = (poligono: { x: number; y: number }[]): number => {
      let suma = 0;
      for (let i = 0; i < poligono.length; i += 1) {
        const a = poligono[i]!;
        const b = poligono[(i + 1) % poligono.length]!;
        suma += a.x * b.y - b.x * a.y;
      }
      return Math.abs(suma) / 2;
    };
    const areaContorno = area(geo.contorno);
    const areaCaras = geo.caras.reduce((suma, cara) => suma + area(cara), 0);
    expect(Math.abs(areaCaras - areaContorno) / areaContorno).toBeLessThan(0.001);

    for (const cara of geo.alrededor) {
      expect(cara).toHaveLength(5);
    }
  });

  test('el SVG calculado muestra el valor, centra el número y cabe en la caja', () => {
    const html = renderToStaticMarkup(createElement(Dado, { tono: 'esperanza', valor: 12, tam: 100, estado: 'quieto' }));
    expect(html).toContain('viewBox="0 0 100 100"');
    expect(html).toContain('>12</text>');
    expect(html).toContain('dominant-baseline="central"');
    expect(html).toContain('font-size="42"');
    expect(html).toContain('dado__cara--mas-honda');
    const polyCoords = [...html.matchAll(/points="([^"]+)"/g)].map((m) =>
      m[1]!.trim().split(/\s+/).map((par) => par.split(',').map(Number)),
    );
    expect(polyCoords.length).toBeGreaterThanOrEqual(6);
    for (const puntos of polyCoords) {
      for (const [x, y] of puntos) {
        expect(x!).toBeGreaterThanOrEqual(0);
        expect(x!).toBeLessThanOrEqual(100);
        expect(y!).toBeGreaterThanOrEqual(0);
        expect(y!).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('Casillas', () => {
  test('expone texto accesible, estrés con triángulos y compacta con figura y número', () => {
    const normal = renderToStaticMarkup(createElement(Casillas, { tipo: 'pv', total: 6, marcadas: 3 }));
    expect(normal).toContain('aria-label="3 de 6 puntos de vida disponibles"');
    expect((normal.match(/<svg/g) ?? []).length).toBe(6);
    const estres = renderToStaticMarkup(createElement(Casillas, { tipo: 'estres', total: 6, marcadas: 2 }));
    expect(estres).toContain('d="M8 2 L15 18 L1 18 Z"');
    const compacta = renderToStaticMarkup(createElement(Casillas, { tipo: 'estres', total: 12, marcadas: 5, compacta: true }));
    expect(compacta).toContain('aria-label="5 de 12 puntos de estrés acumulados"');
    expect(compacta).toContain('5/12');
    expect((compacta.match(/<svg/g) ?? []).length).toBe(1);
    expect(compacta).toContain('casillas__figura--llena');
  });

  test.each([
    ['pv', 0, 6, 'puntos de vida'],
    ['pv', 2, 4, 'puntos de vida'],
    ['pv', 6, 0, 'puntos de vida'],
    ['armadura', 0, 6, 'casillas de armadura'],
    ['armadura', 2, 4, 'casillas de armadura'],
    ['armadura', 6, 0, 'casillas de armadura'],
    ['esperanza', 0, 0, 'puntos de esperanza'],
    ['esperanza', 2, 2, 'puntos de esperanza'],
    ['esperanza', 6, 6, 'puntos de esperanza'],
  ] as const)('%s con valor %i muestra %i de 6 disponibles', (tipo, marcadas, disponibles, etiqueta) => {
    const html = renderToStaticMarkup(createElement(Casillas, { tipo, total: 6, marcadas }));
    expect(html).toContain(`aria-label="${disponibles} de 6 ${etiqueta} disponibles"`);
    expect((html.match(/<svg/g) ?? []).length).toBe(6);
    expect(html.match(/casillas__figura--llena/g) ?? []).toHaveLength(disponibles);
    expect(html.match(/class="casillas__figura"/g) ?? []).toHaveLength(6 - disponibles);
  });

  test.each([
    ['pv', 4, 6, 'puntos de vida'],
    ['pv', 10, 0, 'puntos de vida'],
    ['armadura', 4, 6, 'casillas de armadura'],
    ['armadura', 10, 0, 'casillas de armadura'],
    ['esperanza', 4, 4, 'puntos de esperanza'],
    ['esperanza', 0, 0, 'puntos de esperanza'],
  ] as const)('%s en compacta con valor %i muestra %i de 10 disponibles', (tipo, marcadas, disponibles, etiqueta) => {
    const html = renderToStaticMarkup(createElement(Casillas, { tipo, total: 10, marcadas, compacta: true }));
    expect(html).toContain(`${disponibles}/10`);
    expect(html).toContain(`aria-label="${disponibles} de 10 ${etiqueta} disponibles"`);
    expect((html.match(/<svg/g) ?? []).length).toBe(1);
    expect(html.includes('casillas__figura--llena')).toBe(disponibles > 0);
  });

  test.each([0, 2, 6])('con %i de Estrés se llena un triángulo por cada punto acumulado', (marcadas) => {
    const html = renderToStaticMarkup(createElement(Casillas, { tipo: 'estres', total: 6, marcadas }));
    expect(html).toContain(`aria-label="${marcadas} de 6 puntos de estrés acumulados"`);
    expect(html.match(/casillas__figura--llena/g) ?? []).toHaveLength(marcadas);
    expect(html.match(/class="casillas__figura"/g) ?? []).toHaveLength(6 - marcadas);
  });

  test.each([0, 4, 10])('la vista compacta indica %i de 10 de Estrés acumulado', (marcadas) => {
    const html = renderToStaticMarkup(createElement(Casillas, { tipo: 'estres', total: 10, marcadas, compacta: true }));
    expect(html).toContain(`${marcadas}/10`);
    expect(html).toContain(`aria-label="${marcadas} de 10 puntos de estrés acumulados"`);
    expect(html.includes('casillas__figura--llena')).toBe(marcadas > 0);
  });
});

describe('Hoja', () => {
  test('cerrada no pinta nada', () => {
    const html = renderToStaticMarkup(
      createElement(Hoja, { abierto: false, onCerrar: () => undefined, titulo: 'Título' }, 'Contenido'),
    );
    expect(html).toBe('');
  });

  test('kit/index.ts ya no exporta Pestanas ni useSinInercia', async () => {
    const kit = await import('../src/web/kit/index.ts');
    expect('Pestanas' in kit).toBe(false);
    expect('useSinInercia' in kit).toBe(false);
  });
});
