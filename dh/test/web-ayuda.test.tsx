import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ClientCapabilities } from '../src/puertos/capacidades.ts';

const estado = vi.hoisted(() => ({
  voz: false,
  admin: false,
  caps: null as ClientCapabilities | null,
}));

vi.mock('../src/web/store/me.ts', () => ({
  useVoice: () => estado.voz,
  useMe: () => (estado.admin ? { id: 'u1', name: 'Ana', isAdmin: true } : null),
}));

vi.mock('../../src/lib/use-capabilities.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/use-capabilities.ts')>();
  return { ...real, useCapabilities: () => estado.caps };
});

import { Secciones } from '../src/web/ayuda/Secciones.tsx';
import { AYUDA, COMO_JUGAR } from '../src/web/ayuda/textos.ts';
import { pedirVersiones } from '../src/puertos/Acerca.tsx';

const capacidades = (stt: boolean): ClientCapabilities => ({
  language: 'es',
  story: { configured: false, reachable: false },
  utility: { configured: false },
  images: { configured: false, reachable: false, backend: '' },
  tts: { configured: false, reachable: false },
  stt: { configured: stt, backend: stt ? 'whisper' : 'none' },
  voice: { enabled: false, mode: '' },
  features: {},
});

function pinta(secciones: typeof AYUDA): string {
  return renderToStaticMarkup(createElement(Secciones, { secciones }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  estado.voz = false;
  estado.admin = false;
  estado.caps = null;
});

describe('secciones de ayuda', () => {
  test('pinta textos, iconos y etiquetas completas; sin voz, micrófono ni admin oculta sus renglones', () => {
    const como = pinta(COMO_JUGAR);
    expect(como).toContain('Qué es esto');
    expect(como).toContain('Para empezar');
    expect(como).toContain('Nueva partida');
    expect(como).toContain('Con Esperanza');
    expect(como).not.toContain('El micrófono de la caja convierte tu voz en texto.');
    expect((como.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(6);

    const ayuda = pinta(AYUDA);
    expect(ayuda).toContain('La cabecera');
    expect(ayuda).toContain('Cómo jugar');
    expect(ayuda).not.toContain('El DJ puede leer en voz alta.');
    expect(ayuda).not.toContain('El micrófono de la caja escribe lo que dices.');
    expect(ayuda).not.toContain('Inteligencia artificial, voz, cuentas y respaldos.');
  });

  test('los renglones salen según voz, micrófono y administrador', () => {
    estado.voz = true;
    const conVoz = pinta(AYUDA);
    expect(conVoz).toContain('El DJ puede leer en voz alta.');
    expect(conVoz).not.toContain('El micrófono de la caja escribe lo que dices.');

    estado.voz = false;
    estado.caps = capacidades(true);
    expect(pinta(COMO_JUGAR)).toContain('El micrófono de la caja convierte tu voz en texto.');
    const conMicro = pinta(AYUDA);
    expect(conMicro).toContain('El micrófono de la caja escribe lo que dices.');
    expect(conMicro).not.toContain('El DJ puede leer en voz alta.');
    expect(conMicro).not.toContain('Inteligencia artificial, voz, cuentas y respaldos.');

    estado.caps = capacidades(false);
    expect(pinta(COMO_JUGAR)).not.toContain('El micrófono de la caja convierte tu voz en texto.');
    expect(pinta(AYUDA)).not.toContain('El micrófono de la caja escribe lo que dices.');

    estado.admin = true;
    expect(pinta(AYUDA)).toContain('Inteligencia artificial, voz, cuentas y respaldos.');
  });
});

describe('Acerca de', () => {
  test('lee las dos versiones cuando responden', async () => {
    const pedidas: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      pedidas.push(url);
      if (url === '/api/about') {
        return new Response(JSON.stringify({ build: { label: 'v1.2.3' } }), { status: 200 });
      }
      if (url === '/dh/api/health') {
        return new Response(JSON.stringify({ version: '0.4.3' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    await expect(pedirVersiones()).resolves.toEqual({ motor: 'v1.2.3', mesa: '0.4.3' });
    expect(pedidas.sort()).toEqual(['/api/about', '/dh/api/health']);
  });

  test('si una versión no llega queda nula y la otra se conserva', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/about') return new Response(JSON.stringify({ build: { label: 'v2.0.0' } }), { status: 200 });
      return new Response('error', { status: 500 });
    });
    await expect(pedirVersiones()).resolves.toEqual({ motor: 'v2.0.0', mesa: null });

    vi.stubGlobal('fetch', async () => {
      throw new Error('sin red');
    });
    await expect(pedirVersiones()).resolves.toEqual({ motor: null, mesa: null });
  });
});
