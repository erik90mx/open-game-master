import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { User } from '../src/shared/types.ts';

const estado = vi.hoisted(() => ({
  me: undefined as User | null | undefined,
  fallo: false,
  ruta: '/',
  refrescos: 0,
  cierres: 0,
}));

vi.mock('../src/web/store/me.ts', () => ({
  useMe: () => estado.me,
  useMeFallo: () => estado.fallo,
  refrescaMe: async () => {
    estado.refrescos += 1;
  },
  cierraSesionLocal: () => {
    estado.cierres += 1;
  },
  useVoice: () => false,
}));

vi.mock('../src/web/router.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/web/router.ts')>();
  return { ...real, useRoute: () => estado.ruta };
});

import { App } from '../src/web/App.tsx';
import { Cabecera } from '../src/web/kit/Cabecera.tsx';
import { api, pedir } from '../src/web/api.ts';
import { pinta } from './pinta.ts';

const ana: User = { id: 'u1', name: 'Ana', avatar: '/ana.png', isAdmin: false };

afterEach(() => {
  estado.me = undefined;
  estado.fallo = false;
  estado.ruta = '/';
  estado.refrescos = 0;
  estado.cierres = 0;
  vi.unstubAllGlobals();
});

describe('Cabecera de DH', () => {
  test('con sesión pone marca, comunidad, campana, cómo jugar, nombre y cuenta en su orden', () => {
    estado.me = ana;
    const html = renderToStaticMarkup(createElement(Cabecera));
    expect(html).toContain('Open Game Master');
    expect(html).toContain('href="/dh/"');
    expect(html).toContain('Discord');
    expect(html).toContain('Notificaciones');
    expect(html).toContain('aria-label="Cómo jugar"');
    expect(html).toContain('aria-hidden="true">Ana</span>');
    expect(html).toContain('aria-label="Cuenta"');
    expect(html).toContain('/ana.png');
    expect(html.indexOf('Open Game Master')).toBeLessThan(html.indexOf('Discord'));
    expect(html.indexOf('Discord')).toBeLessThan(html.indexOf('Notificaciones'));
    expect(html.indexOf('Notificaciones')).toBeLessThan(html.indexOf('Cómo jugar'));
    expect(html.indexOf('Cómo jugar')).toBeLessThan(html.indexOf('Ana'));
    expect(html.indexOf('Ana')).toBeLessThan(html.indexOf('aria-label="Cuenta"'));
  });

  test('mientras no sabe quién es solo está la marca; sin sesión suma Cómo jugar', () => {
    estado.me = undefined;
    const cargando = renderToStaticMarkup(createElement(Cabecera));
    expect(cargando).toContain('Open Game Master');
    expect(cargando).not.toContain('<button');
    expect(cargando).not.toContain('Notificaciones');

    estado.me = null;
    const sinSesion = renderToStaticMarkup(createElement(Cabecera));
    expect(sinSesion).toContain('Open Game Master');
    expect(sinSesion).toContain('aria-label="Cómo jugar"');
    expect(sinSesion).not.toContain('Notificaciones');
    expect(sinSesion).not.toContain('aria-label="Cuenta"');
  });

  test('el aviso de borrado va debajo del travesaño', () => {
    estado.me = { ...ana, deletionDueAt: '2026-12-31T00:00:00.000Z' };
    const html = renderToStaticMarkup(createElement(Cabecera));
    expect(html).toContain('role="status"');
    expect(html.indexOf('</header>')).toBeLessThan(html.indexOf('role="status"'));
  });
});

describe('dónde sale la cabecera y cómo entra la sesión', () => {
  test('sale arriba de main fuera de la mesa y del libro', () => {
    estado.me = ana;
    estado.ruta = '/no-existe';
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('class="motor cabecera"');
    expect(html.indexOf('class="motor cabecera"')).toBeLessThan(html.indexOf('<main'));

    for (const ruta of ['/reglas', '/partida/abc']) {
      estado.ruta = ruta;
      expect(renderToStaticMarkup(createElement(App))).not.toContain('class="motor cabecera"');
    }
  });

  test('sin sesión muestra la entrada en la misma dirección y no la página', async () => {
    estado.me = null;
    estado.ruta = '/personajes/ana';
    const html = await pinta(createElement(App));
    expect(html).toContain('Es la misma cuenta que en 5e.');
    expect(html).toContain('autoComplete="username"');
    expect(html).not.toContain('Página no encontrada');
  });

  test('un fallo de red no pide entrar: ofrece reintentar', () => {
    estado.me = undefined;
    estado.fallo = true;
    estado.ruta = '/';
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Reintentar');
    expect(html).not.toContain('Es la misma cuenta que en 5e.');
    expect(html).not.toContain('autocomplete="username"');
  });

  test('con cambio de contraseña pendiente enseña ChangePasswordForm en lugar de la página', async () => {
    estado.me = { ...ana, mustChangePassword: true };
    estado.ruta = '/';
    const html = await pinta(createElement(App));
    expect(html).toContain('Elige una contraseña nueva');
    expect(html).toContain('Contraseña actual');
    expect(html).toContain('Confirmar contraseña nueva');
    expect(html).not.toContain('Cargando tus partidas');
  });
});

describe('un 401 no saca del sitio', () => {
  test('cierra la sesión local y conserva la dirección; ya no existe goLogin', async () => {
    const asignadas: string[] = [];
    vi.stubGlobal('window', { location: { assign: (url: string) => asignadas.push(url) } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Necesitas iniciar sesión.' }), { status: 401 })),
    );
    await expect(pedir('/campaigns')).rejects.toMatchObject({ status: 401 });
    expect(estado.cierres).toBe(1);
    expect(asignadas).toEqual([]);
    expect(api).not.toHaveProperty('goLogin');
  });
});
