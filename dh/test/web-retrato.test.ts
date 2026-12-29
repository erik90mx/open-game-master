import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { deletePortrait, getPortraits, pedir, uploadPortrait } from '../src/web/api.ts';
import { RetratoEditable } from '../src/web/sheet/EditorRetrato.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('retrato editable', () => {
  test('el botón de cambiar retrato lleva su nombre accesible y la palabra Cambiar', () => {
    const html = renderToStaticMarkup(
      createElement(RetratoEditable, {
        nombre: 'Kael',
        visible: null,
        galeria: [],
        onElegir: () => true,
      }),
    );
    expect(html).toContain('aria-label="Cambiar retrato de Kael"');
    expect(html).toContain('Cambiar');
  });

  test('con la hoja cerrada no se pinta la galería ni el encuadre', () => {
    const html = renderToStaticMarkup(
      createElement(RetratoEditable, {
        nombre: 'Kael',
        visible: null,
        galeria: ['/retratos/kael.webp'],
        onElegir: () => true,
      }),
    );
    expect(html).not.toContain('Tus imágenes');
    expect(html).not.toContain('Del juego');
    expect(html).not.toContain('Encuadra el retrato');
    expect(html).not.toContain('editor-retrato');
  });
});

describe('cliente HTTP de retratos', () => {
  test('pedir manda un Blob tal cual conservando su tipo', async () => {
    const fetchFalso = vi.fn(
      async (_entrada: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response(JSON.stringify({ id: 'p1', url: '/portraits/p1.webp', at: '2026-01-01' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchFalso);
    const blob = new Blob(['bytes-de-imagen'], { type: 'image/webp' });
    const respuesta = await uploadPortrait(blob);

    expect(respuesta).toEqual({ id: 'p1', url: '/portraits/p1.webp', at: '2026-01-01' });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe('/dh/api/portraits');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(blob);
    const headers = init?.headers as Headers;
    expect(headers.get('content-type')).toBe('image/webp');
    expect(headers.get('accept')).toBe('application/json');
  });

  test('lo demás sigue yendo como JSON y las rutas de retratos usan su método', async () => {
    const fetchFalso = vi.fn(
      async (_entrada: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchFalso);
    const cuerpo = { hola: 'mundo' } as unknown as BodyInit;
    await pedir('/prueba', { method: 'POST', body: cuerpo });
    const [, initJson] = fetchFalso.mock.calls[0]!;
    expect(initJson?.body).toBe('{"hola":"mundo"}');
    const headersJson = initJson!.headers as Headers;
    expect(headersJson.get('content-type')).toBe('application/json');

    fetchFalso.mockClear();
    fetchFalso.mockImplementation(
      async (_entrada: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response(JSON.stringify({ portraits: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    await expect(getPortraits()).resolves.toEqual({ portraits: [] });
    expect(fetchFalso.mock.calls[0]?.[0]).toBe('/dh/api/portraits');

    fetchFalso.mockClear();
    fetchFalso.mockImplementation(
      async (_entrada: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response(JSON.stringify({ ok: true, cleared: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    await expect(deletePortrait('p 1')).resolves.toEqual({ ok: true, cleared: true });
    expect(fetchFalso.mock.calls[0]?.[0]).toBe('/dh/api/portraits/p%201');
    expect(fetchFalso.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });
});
