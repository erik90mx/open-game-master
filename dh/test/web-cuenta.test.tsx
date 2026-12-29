import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { MOTOR } from '../src/puertos/alias.mjs';
import { motorApi } from '../src/puertos/vite-motor.mjs';
import { aDh } from '../src/puertos/rutas.ts';
import Link from '../src/puertos/enlace.tsx';
import { useT, useTp } from '../src/puertos/idioma.ts';
import { Amigos, Ajustes, Panel } from '../src/web/pages/Cuenta.tsx';
import SettingsPage from '@/app/settings/page';
import AdminPage from '@/app/admin/page';

const sesion = vi.hoisted(() => ({
  valor: { loading: false, me: null as { id: string; username: string; avatar: null; isAdmin: boolean } | null, error: null },
}));

vi.mock('../../src/lib/use-me.ts', () => ({
  useMe: () => sesion.valor,
}));

vi.mock('../src/web/store/me.ts', () => ({
  useMe: () => ({ id: 'u1', name: 'Ana', avatar: null, isAdmin: false }),
  refrescaMe: () => Promise.resolve(),
  useVoice: () => false,
  cierraSesionLocal: () => undefined,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  sesion.valor = { loading: false, me: null, error: null };
});

function archivo(final: string): string {
  const dir = path.join(MOTOR, 'src');
  const pila = [dir];
  while (pila.length) {
    const actual = pila.pop()!;
    for (const entrada of fs.readdirSync(actual, { withFileTypes: true })) {
      const ruta = path.join(actual, entrada.name);
      if (entrada.isDirectory()) pila.push(ruta);
      else if (ruta.endsWith(`/${final}`) || entrada.name === final) {
        if (ruta.replaceAll('\\', '/').endsWith(`/${final}`)) return ruta;
      }
    }
  }
  throw new Error(`No existe ${final}`);
}

describe('páginas de Cuenta', () => {
  test('las tres montan la página del motor dentro de .motor.cuenta, con Cargando', () => {
    for (const pagina of [Ajustes, Panel, Amigos]) {
      const html = renderToStaticMarkup(createElement(pagina));
      expect(html).toContain('<div class="motor cuenta">');
      expect(html).toContain('role="status"');
      expect(html).toContain('Cargando…');
    }
  });

  test('el traductor es siempre el mismo: uno nuevo en cada pintada pedía los datos sin parar', () => {
    expect(useT()).toBe(useT());
    expect(useTp()).toBe(useTp());
  });

  test('sin permiso de administrador, el Panel lo dice y ofrece volver', () => {
    sesion.valor = {
      loading: false,
      me: { id: 'u1', username: 'Ana', avatar: null, isAdmin: false },
      error: null,
    };
    const html = renderToStaticMarkup(createElement(AdminPage)).replaceAll('&amp;', '&');
    expect(html).toContain('Solo administradores.');
    expect(html).toContain('href="/dh/"');
    expect(html).toContain('Volver a mis partidas');
  });

  test('Ajustes monta con una cuenta falsa y conserva sus secciones', () => {
    sesion.valor = {
      loading: false,
      me: { id: 'u1', username: 'Ana', avatar: null, isAdmin: false },
      error: null,
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    const html = renderToStaticMarkup(createElement(SettingsPage));
    expect(html).toContain('Ajustes de la cuenta');
    expect(html).toContain('Imagen de perfil');
    expect(html).toContain('Apariencia');
    expect(html).toContain('href="/dh/"');
    for (const href of ['/terms', '/privacy', '/licenses']) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="/dh/terms"');
  });

  test('amigos invita por /dh/api/amigos/invita y lista las partidas de DH', () => {
    const ruta = archivo('friends/page.tsx');
    const salida = motorApi().transform(fs.readFileSync(ruta, 'utf8'), ruta)?.code ?? '';
    expect(salida).toContain('"/dh/api/amigos/invita"');
    expect(salida).toContain('fetch("/dh/api/amigos/partidas")');
  });

  test('los enlaces del motor que DH no tiene quedan como enlace normal a 5e', () => {
    for (const href of ['/terms', '/privacy', '/licenses', '/setup']) {
      expect(aDh(href)).toBeNull();
      const html = renderToStaticMarkup(createElement(Link, { href }, 'Fuera'));
      expect(html).toBe(`<a href="${href}">Fuera</a>`);
    }
  });

  test('los textos fijos de estas páginas salen en español', () => {
    const casos: Array<[string, string[]]> = [
      ['DeleteAccountDialog.tsx', ['Los mensajes que escribiste en partidas de otras personas', 'Cancelar']],
      ['ToolsDroppedLine.tsx', ['El último turno del DJ']],
      ['model-blanks.ts', ['modelos de narración', 'modelos de transcripción']],
    ];
    for (const [final, textos] of casos) {
      const ruta = archivo(final);
      const salida = motorApi().transform(fs.readFileSync(ruta, 'utf8'), ruta)?.code ?? '';
      for (const texto of textos) expect(salida).toContain(texto);
    }
  });
});
