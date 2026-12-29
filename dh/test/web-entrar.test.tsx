import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { User } from '../src/shared/types.ts';

const estado = vi.hoisted(() => ({
  me: null as User | null | undefined,
  onAuthed: null as null | ((usuario: { id: string; username: string }) => void),
  refrescos: 0,
}));

vi.mock('../src/web/store/me.ts', () => ({
  useMe: () => estado.me,
  useMeFallo: () => false,
  refrescaMe: async () => {
    estado.refrescos += 1;
    estado.me = { id: 'u1', name: 'Ana', avatar: null, isAdmin: false };
  },
  cierraSesionLocal: () => undefined,
  useVoice: () => false,
}));

vi.mock('../../src/app/AuthForm.tsx', () => ({
  default: ({ onAuthed }: { onAuthed: (usuario: { id: string; username: string }) => void }) => {
    estado.onAuthed = onAuthed;
    return createElement('form', { 'data-auth': 'prueba' });
  },
}));

vi.mock('../src/web/router.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/web/router.ts')>();
  return { ...real, useRoute: () => '/no-existe' };
});

import { App } from '../src/web/App.tsx';
import Entrar from '../src/web/pages/Entrar.tsx';
import { pinta } from './pinta.ts';

afterEach(() => {
  estado.me = null;
  estado.onAuthed = null;
  estado.refrescos = 0;
});

describe('Entrar', () => {
  test('al entrar refresca la sesión y deja ver la página pedida en la misma dirección', async () => {
    const html = await pinta(createElement(App));
    expect(html).toContain('Es la misma cuenta que en 5e.');
    expect(html).toContain('data-auth="prueba"');
    expect(html).not.toContain('Página no encontrada');

    expect(estado.onAuthed).toBeTypeOf('function');
    estado.onAuthed!({ id: 'u1', username: 'Ana' });
    await Promise.resolve();
    await Promise.resolve();
    expect(estado.refrescos).toBe(1);

    const despues = renderToStaticMarkup(createElement(App));
    expect(despues).not.toContain('data-auth="prueba"');
    expect(despues).toContain('Página no encontrada');
  });

  test('la tarjeta lleva el bosque alto, el nombre y la frase de cuenta compartida', () => {
    const html = renderToStaticMarkup(createElement(Entrar));
    expect(html).toContain('bosque--alto');
    expect(html).toContain('<h1 tabindex="-1">Mesa DH</h1>');
    expect(html).toContain('Es la misma cuenta que en 5e.');
  });
});
