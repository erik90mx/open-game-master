import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Dado } from '../src/web/kit/Dado.tsx';
import { writeLettering, writeUiScale } from '../src/puertos/tema.ts';
import { prefersReducedMotion, writeMotionChoice } from '@/lib/effects-mode';
import fontRem from '../../scripts/postcss-font-rem.mjs';

const RAIZ = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function ventanaFalsa(almacen = new Map<string, string>()) {
  const dataset: Record<string, string> = {};
  const propiedades = new Map<string, string>();
  const root = {
    style: {
      fontSize: '',
      setProperty: (clave: string, valor: string) => propiedades.set(clave, valor),
      getPropertyValue: (clave: string) => propiedades.get(clave) ?? '',
    },
    dataset,
    lang: '',
  };
  const document = { documentElement: root, styleSheets: [], adoptedStyleSheets: [], head: {}, body: {} };
  const listeners = new Map<string, Set<(evento: unknown) => void>>();
  const window = {
    document,
    localStorage: {
      getItem: (clave: string) => almacen.get(clave) ?? null,
      setItem: (clave: string, valor: string) => almacen.set(clave, String(valor)),
      removeItem: (clave: string) => almacen.delete(clave),
    },
    matchMedia: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
    addEventListener: (tipo: string, fn: (evento: unknown) => void) => {
      if (!listeners.has(tipo)) listeners.set(tipo, new Set());
      listeners.get(tipo)?.add(fn);
    },
    removeEventListener: (tipo: string, fn: (evento: unknown) => void) => listeners.get(tipo)?.delete(fn),
    dispatchEvent: (evento: { type: string }) => {
      for (const fn of listeners.get(evento.type) ?? []) fn(evento);
      return true;
    },
  };
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('navigator', { deviceMemory: 8 });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { dataset, propiedades, almacen, root };
}

afterEach(() => {
  ventanaFalsa();
  writeMotionChoice('auto');
  writeUiScale(1);
  writeLettering('book');
  vi.unstubAllGlobals();
});

describe('tamaño, letra y movimiento', () => {
  test('data-letra grande desde 120 % y letra simple en html', () => {
    const { dataset, root } = ventanaFalsa();
    writeUiScale(1.15);
    expect(dataset).not.toHaveProperty('letra');
    writeUiScale(1.2);
    expect(dataset.letra).toBe('grande');
    writeLettering('plain');
    expect(dataset.lettering).toBe('plain');
    writeUiScale(1.5);
    expect(root.style.fontSize).toBe('150%');
    writeUiScale(1);
    expect(dataset).not.toHaveProperty('letra');
    expect(root.style.fontSize).toBe('');

    const tokens = readFileSync(path.join(RAIZ, 'src/web/styles/tokens.css'), 'utf8');
    expect(tokens).toMatch(/html\[data-lettering='plain'\][\s\S]*--fuente-gotica:\s*var\(--fuente-texto\)/);
    expect(tokens).toMatch(/--fuente-titulo:\s*var\(--fuente-texto\)/);
  });

  test('Quieto llega a los efectos, al dado y a las luciérnagas, luz y libro', () => {
    const { dataset } = ventanaFalsa();
    writeMotionChoice('still');
    expect(prefersReducedMotion()).toBe(true);
    expect(dataset.reducedMotion).toBe('reduce');
    const html = renderToStaticMarkup(createElement(Dado, { tono: 'esperanza', valor: 7, estado: 'girando' }));
    expect(html).toContain('>7</text>');
    writeMotionChoice('auto');
    expect(dataset).not.toHaveProperty('reducedMotion');

    const css = ['src/web/styles/base.css', 'src/web/kit/BosquePintado.css', 'src/web/libro/libro.css']
      .map((ruta) => readFileSync(path.join(RAIZ, ruta), 'utf8'))
      .join('\n');
    expect(css).toContain("html[data-reduced-motion='reduce'] *,");
    expect(css).toContain("html[data-reduced-motion='reduce'] .bosque__luz");
    expect(css).toContain("html[data-reduced-motion='reduce'] .rb-cover");
  });

  test('la barra de pestañas con letra grande esconde solo los nombres que no están activos', () => {
    const css = readFileSync(path.join(RAIZ, 'src/web/table/Mesa.css'), 'utf8');
    expect(css).toContain('@media (max-width: 480px)');
    expect(css).toContain('html[data-letra="grande"] .mesa__barra nav > button:not([aria-current=\'page\']) .eyebrow');
    expect(css).toMatch(/clip:\s*rect\(0,\s*0,\s*0,\s*0\)/);
  });
});

describe('PostCSS de tamaños', () => {
  test('a 100 % el CSS propio conserva sus tamaños y no aparecen px sin convertir', async () => {
    const web = path.join(RAIZ, 'src/web');
    const hojas = readdirSync(web, { recursive: true, encoding: 'utf8' }).filter(
      (ruta) => ruta.endsWith('.css') && !/^(motor)[\\/]/.test(ruta),
    );
    expect(hojas.length).toBeGreaterThan(10);
    for (const hoja of hojas) {
      const css = readFileSync(path.join(web, hoja), 'utf8');
      const original = postcss.parse(css);
      const antes = new Map<string, string>();
      original.walkDecls(/^(font-size|line-height)$/, (decl) => {
        antes.set(`${decl.parent?.toString()}|${decl.prop}`, decl.value);
      });
      const { css: salida } = await postcss([fontRem()]).process(css, { from: undefined });
      const despues = new Map<string, string>();
      postcss.parse(salida).walkDecls(/^(font-size|line-height)$/, (decl) => {
        despues.set(`${decl.parent?.toString()}|${decl.prop}`, decl.value);
      });
      expect(despues, hoja).toEqual(antes);
      expect(salida, hoja).not.toMatch(/font-size:\s*[0-9.]+px/);
    }
  });
});

test('Theme se llama Apariencia y la ropa de opciones usa el oro para lo elegido', async () => {
  const { useT } = await import('../src/puertos/idioma.ts');
  function Sonda() {
    return createElement('span', null, useT()('Theme'));
  }
  expect(renderToStaticMarkup(createElement(Sonda))).toContain('Apariencia');
  const css = readFileSync(path.join(RAIZ, 'src/web/styles/apariencia.css'), 'utf8');
  expect(css).toContain('.theme-panel');
  expect(css).toContain('.display-option');
  expect(css).toContain('max-height: 80dvh');
  expect(css).toContain("button[aria-pressed='true']");
  expect(css).toMatch(/background:\s*var\(--oro\)/);
  expect(css).toContain('var(--toque)');
});
