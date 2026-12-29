import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PaginaLibroRespuesta } from '../src/shared/libro.ts';
import { MOTOR } from '../src/puertos/alias.mjs';
import { motorApi } from '../src/puertos/vite-motor.mjs';
import { PagePrep } from '../src/puertos/PagePrep.tsx';

const RAIZ = path.resolve(import.meta.dirname, '..');
const REGLA = path.join(MOTOR, 'src/components/rulebook');

const sonda = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock('@/components/rulebook/RulebookReader', () => ({
  RulebookReader: (props: Record<string, unknown>) => {
    sonda.props = props;
    return createElement('div', { 'data-lector': '1' });
  },
}));

import { LibroPagina } from '../src/web/libro/Libro.tsx';
import { useT, useTp } from '../src/puertos/idioma.ts';

const ventanaOriginal = (globalThis as { window?: unknown }).window;

function conVentana(search: string): string[] {
  const reemplazadas: string[] = [];
  const ventana = {
    location: { pathname: '/dh/reglas', search },
    history: {
      replaceState: (_estado: unknown, _titulo: string, url: string) => {
        reemplazadas.push(url);
      },
    },
    localStorage: { getItem: () => null, setItem: () => undefined },
  };
  (globalThis as { window?: unknown }).window = ventana;
  return reemplazadas;
}

afterEach(() => {
  if (ventanaOriginal === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = ventanaOriginal;
  sonda.props = null;
});

describe('retoques del libro sobre el motor', () => {
  test('el lector queda con nuestras rutas, claves, portada y arte', () => {
    const plugin = motorApi();
    const lector = fs.readFileSync(path.join(REGLA, 'RulebookReader.tsx'), 'utf8');
    const salida = plugin.transform(lector, '/repo/motor/src/components/rulebook/RulebookReader.tsx')!.code;
    expect(salida).toContain('"mesa-dh.libro.ultima"');
    expect(salida).toContain('"mesa-dh.libro.separadores"');
    expect(salida).toContain('"/dh/api/rulebook"');
    expect(salida).toContain('`/dh/api/rulebook/pages/');
    expect(salida).toContain('"en-dos-minutos"');
    expect(salida).toContain('>Mesa DH<');
    expect(salida).toContain('"/dh/dados.svg"');
    expect(salida).not.toContain('"odm.rulebook.last"');
    expect(salida).not.toContain('"/api/rulebook"');
    expect(salida).not.toContain('wax-seal-gold');

    const contenido = fs.readFileSync(path.join(REGLA, 'RulebookContents.tsx'), 'utf8');
    const salidaContenido = plugin.transform(contenido, '/repo/motor/src/components/rulebook/RulebookContents.tsx')!.code;
    expect(salidaContenido).toContain('`/dh/api/rulebook/search?q=');
    expect(salidaContenido).toContain('>Mesa DH<');
    expect(salidaContenido).toContain('Mesa DH es un proyecto de aficionados, sin fines de lucro.');
    expect(salidaContenido).toContain('https://darringtonpress.com/license');
    expect(salidaContenido).toContain('https://www.daggerheart.com/srd');
    expect(salidaContenido).toContain('target="_blank" rel="noreferrer"');
    expect(salidaContenido).toContain('onClick={() => onOpen("creditos")}');
    expect(salidaContenido).not.toContain('Wizards of the Coast');
    expect(salidaContenido).not.toContain('CC-BY-4.0');

    const pagina = fs.readFileSync(path.join(REGLA, 'RulebookPage.tsx'), 'utf8');
    const salidaPagina = plugin.transform(pagina, '/repo/motor/src/components/rulebook/RulebookPage.tsx')!.code;
    expect(salidaPagina).toContain('from "@/components/rulebook/PagePrep"');
    expect(salidaPagina).not.toContain('from "./PagePrep"');
  });

  test('ninguna pieza trae el estilo crudo del motor', () => {
    for (const archivo of fs.readdirSync(REGLA).filter((nombre) => nombre.endsWith('.tsx'))) {
      const codigo = fs.readFileSync(path.join(REGLA, archivo), 'utf8');
      const salida = motorApi().transform(codigo, `/repo/motor/src/components/rulebook/${archivo}`)?.code ?? codigo;
      expect(salida, archivo).not.toMatch(/import ["'][^"']+\.css["']/);
    }
  });

  test('los estilos generados conservan las clases que el lector arma sobre la marcha', () => {
    const css = fs.readFileSync(path.join(RAIZ, 'src/web/motor/estilos.gen.css'), 'utf8');
    for (const regla of ['.rb-turning-forward .rb-turner', '.rb-turning-back .rb-turner', '.rb-h2 {']) expect(css).toContain(regla);
  });

  test('las rutas del libro salen del mismo parámetro de motorApi', () => {
    const lector = fs.readFileSync(path.join(REGLA, 'RulebookReader.tsx'), 'utf8');
    const salida = motorApi('/otro/api/motor').transform(lector, '/repo/motor/src/components/rulebook/RulebookReader.tsx')!.code;
    expect(salida).toContain('"/otro/api/rulebook"');
    expect(salida).toContain('`/otro/api/rulebook/pages/');
    expect(salida).not.toContain('"/dh/api/rulebook"');
  });
});

describe('textos del libro', () => {
  const archivos = ['RulebookReader.tsx', 'RulebookDialog.tsx', 'RulebookContents.tsx', 'RulebookPage.tsx', 'PagePrep.tsx'];
  const claves = new Set<string>();
  for (const archivo of archivos) {
    const codigo = fs.readFileSync(path.join(REGLA, archivo), 'utf8');
    for (const m of codigo.matchAll(/\btp?\(\s*(["'])((?:\\.|(?!\1).)*)\1/g)) {
      claves.add(m[2]!.replace(/\\"/g, '"').replace(/\\'/g, "'"));
    }
  }
  for (const clave of [
    "The Player's Handbook, as far as the SRD opens it: making a hero, playing the game, and every spell.",
    "The Dungeon Master's Guide, as far as the SRD opens it: hazards to run and every magic item.",
    "The Monster Manual, as far as the SRD opens it: every stat block, the beasts, and the people of the world.",
    'The table runs this',
    'Prepared in a workshop tool the table runs',
    'Prepared as words the GM runs',
    'Read here; the GM runs it',
    'Conditions',
    'Actions in combat',
    'Opportunity attacks',
    'Grappling',
    'Cover',
    'Death saves',
    'Advantage',
    'Hiding',
    'Concentration',
    'Resting',
    'Exhaustion',
    'Travel pace',
  ]) {
    claves.add(clave);
  }

  test('todas las cadenas de los cinco archivos están en español y sin Quinta', () => {
    const t = useT();
    const problemas: string[] = [];
    for (const clave of claves) {
      if (clave === '. ' || clave.startsWith('This work includes material')) continue; // la cambia LEGAL_NUEVO
      const español = clave === 'At the table' ? t(clave, { context: 'rulebook.quick' }) : t(clave);
      if (/Quinta|Fifth Edition|SRD|conjuro|monstruo|\b(the|and|of|with|every|from|page|book|search|rule)\b/i.test(español)) {
        problemas.push(`${clave} → ${español}`);
      }
    }
    expect(problemas).toEqual([]);
  });

  test('las frases fijas y la portada interior dicen lo que pide la mesa', () => {
    const t = useT();
    expect(t('The Rulebook')).toBe('Libro de reglas');
    expect(t('Fifth Edition')).toBe('Compatible con Daggerheart™');
    expect(t('Fifth Edition · System Reference Document 5.1')).toBe('Compatible con Daggerheart™');
    expect(t('Chapter {numeral}', { numeral: 'IV' })).toBe('Capítulo IV:');
    expect(t('Book {numeral}', { numeral: 'II' })).toBe('Parte II');
    expect(t('Seek a rule, a spell, a monster')).toBe('Busca una regla, una carta, un adversario');
    expect(t('At the table', { context: 'rulebook.quick' })).toBe('A media partida');
    expect(t('At the table', { context: 'rulebook' })).toBe('A media partida');
    expect(t('At the table')).not.toBe('A media partida');
    expect(t('Begin at chapter I')).toBe('Empezar por el capítulo I');
    for (const clave of [
      'Every rule of the game in one volume: the races and classes, equipment, how to use ability scores, adventuring, combat, spellcasting, every spell, magic item and monster, and the conditions they inflict.',
      "Three books are bound here: the players', the Game Master's and the monsters', each holding all that the reference document opens of the Player's Handbook, the Dungeon Master's Guide and the Monster Manual.",
      'Search from the contents page, or open a chapter. The arrow keys turn the pages, and a bookmark keeps a page one tap away.',
    ]) {
      expect(t(clave)).not.toBe(clave);
    }
    expect(t('Página {n}', { n: 3 })).toBeDefined();
    expect(useTp()('{n} passage found', '{n} passages found', { count: 1, n: 1 })).toBe('1 resultado encontrado');
    expect(useTp()('{n} passage found', '{n} passages found', { count: 2, n: 2 })).toBe('2 resultados encontrados');
  });
});

describe('puerto de arte', () => {
  test('pinta el arte de la página si viene y nada si no', () => {
    const base = { page: { id: 'x', title: 'X', kind: 'monster', md: '', folio: 1 }, chapter: { id: 'c', numeral: 'I', title: 'C' }, prev: null, next: null };
    const sinArte = renderToStaticMarkup(createElement(PagePrep, { data: base as unknown as PaginaLibroRespuesta }));
    expect(sinArte).toBe('');
    const conArte = renderToStaticMarkup(
      createElement(PagePrep, {
        data: { ...base, page: { ...base.page, arte: '/assets/oso.webp' } } as unknown as PaginaLibroRespuesta,
      }),
    );
    expect(conArte).toContain('class="libro__arte"');
    expect(conArte).toContain('loading="lazy"');
    expect(conArte).toContain('alt=""');
    expect(conArte).toContain('src="/assets/oso.webp"');
  });
});

describe('LibroPagina', () => {
  test('sin ?pagina= abre la tapa y lee una sola vez la dirección', () => {
    const reemplazadas = conVentana('');
    const html = renderToStaticMarkup(createElement(LibroPagina));
    expect(html).toContain('<h1 class="sr-only" tabindex="-1">Libro de reglas</h1>');
    expect(html).toContain('aria-label="Volver"');
    expect(html).toContain('href="/dh/"');
    expect(sonda.props?.cover).toBe(true);
    expect(sonda.props?.startAt).toBeUndefined();
    expect(sonda.props?.startAnchor).toBeUndefined();
    const cambiar = sonda.props?.onPageChange as (id: string, ancla?: string) => void;
    cambiar('salud', 'umbrales');
    expect(reemplazadas.at(-1)).toBe('/dh/reglas?pagina=salud&en=umbrales');
    cambiar('salud');
    expect(reemplazadas.at(-1)).toBe('/dh/reglas?pagina=salud');
  });

  test('con ?pagina= y ?en= abre esa página sin tapa', () => {
    conVentana('?pagina=clase-serafin&en=rasgos');
    renderToStaticMarkup(createElement(LibroPagina));
    expect(sonda.props?.cover).toBe(false);
    expect(sonda.props?.startAt).toBe('clase-serafin');
    expect(sonda.props?.startAnchor).toBe('rasgos');
  });
});
