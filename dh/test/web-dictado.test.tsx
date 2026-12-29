import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ClientCapabilities } from '../src/puertos/capacidades.ts';

const estado = vi.hoisted(() => ({
  caps: null as ClientCapabilities | null,
}));

vi.mock('../../src/lib/use-capabilities.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/use-capabilities.ts')>();
  return { ...real, useCapabilities: () => estado.caps };
});

vi.mock('../src/web/store/mesa.tsx', () => ({
  useMesa: () => ({
    id: 'mesa',
    store: { get: () => ({ messages: [] }) },
    me: { id: 'u1', name: 'Ana' },
    mine: {
      character: {
        name: 'Bria', portrait: '/bria.webp', marks: { hp: 1, stress: 0, armor: 0 }, hope: 2,
        level: 1, levelsPending: 1, conditions: [{ id: 'c1', name: 'Vulnerable' }],
      },
      sheet: { hpMax: 6, stressMax: 6, hopeMax: 6, armorMax: 3 },
    },
    view: { id: 'mesa', members: [{ userId: 'u1' }, { userId: 'u2' }], turn: { suggestions: [] } },
    narrating: false,
    sending: false,
    act: { say: async () => true },
    voz: { stop: () => undefined },
  }),
}));

vi.mock('../src/web/store/table.ts', () => ({
  useSlice: (_store: unknown, selector: (estado: { messages: never[] }) => unknown) =>
    selector({ messages: [] }),
}));

vi.mock('../src/web/table/intencion.ts', () => ({
  leerIntencion: () => null,
  quitarCasilla: () => undefined,
  useIntencionCasilla: () => null,
}));

vi.mock('@/app/campaigns/[campaignId]/PushToTalk', () => ({
  PushToTalk: (props: { onTranscript: (texto: string) => void }) =>
    createElement('span', { 'data-dictado': typeof props.onTranscript }, 'micrófono'),
}));

import { Caja, agregarDictado } from '../src/web/table/Caja.tsx';
import { FranjaPersonaje } from '../src/web/table/FranjaPersonaje.tsx';
import { micBlockMessage } from '../src/puertos/seguridad-microfono.ts';

function capacidades(stt: boolean): ClientCapabilities {
  return {
    language: 'es',
    story: { configured: false, reachable: false },
    utility: { configured: false },
    images: { configured: false, reachable: false, backend: '' },
    tts: { configured: false, reachable: false },
    stt: { configured: stt, backend: stt ? 'whisper' : 'none' },
    voice: { enabled: false, mode: '' },
    features: {},
  };
}

afterEach(() => {
  estado.caps = null;
});

describe('personaje activo en la mesa', () => {
  test('la caja pregunta por el personaje de la jugadora', () => {
    const html = renderToStaticMarkup(createElement(Caja));
    expect(html).toContain('placeholder="¿Qué hace Bria?"');
    expect(html).toContain('aria-label="¿Qué hace Bria?"');
  });

  test('la franja conserva los recursos y avisos sin mostrar el retrato ni el nombre', () => {
    const html = renderToStaticMarkup(createElement(FranjaPersonaje));
    expect(html).toContain('aria-label="Abrir hoja de Bria"');
    expect(html).not.toContain('<img');
    expect(html.replace(/<[^>]*>/g, '')).not.toContain('Bria');
    for (const recurso of ['PV', 'Estrés', 'Esperanza', 'Armadura']) {
      expect(html).toContain(`title="${recurso}"`);
    }
    expect(html).toContain('Vulnerable');
    expect(html).toContain('Sube a nivel 2');
  });
});

describe('dictado en la caja', () => {
  test('el texto dictado se agrega con espacio al que ya hay', () => {
    expect(agregarDictado('', 'Hola')).toBe('Hola');
    expect(agregarDictado('Hola', 'mundo')).toBe('Hola mundo');
    expect(agregarDictado('Hola ', 'mundo')).toBe('Hola mundo');
    expect(agregarDictado('Hola', '  mundo  ')).toBe('Hola mundo');
    expect(agregarDictado('  ', 'mundo')).toBe('mundo');
  });

  test('solo sale el micrófono cuando el servidor tiene dictado configurado', () => {
    estado.caps = capacidades(false);
    expect(renderToStaticMarkup(createElement(Caja))).not.toContain('data-dictado');
    estado.caps = capacidades(true);
    expect(renderToStaticMarkup(createElement(Caja))).toContain('data-dictado');
  });

  test('el aviso del micrófono bloqueado sale en español', () => {
    for (const motivo of ['insecure', 'unsupported'] as const) {
      const aviso = micBlockMessage(motivo);
      expect(aviso).not.toMatch(/Microphone|browser|HTTPS\. This page/);
      expect(aviso.length).toBeGreaterThan(10);
    }
    expect(micBlockMessage('insecure')).toContain('HTTPS');
    expect(micBlockMessage('insecure')).toContain('micrófono');
  });

  test('la caja conserva al menos 120 px de texto y el aviso vive sobre ella', () => {
    const css = readFileSync(new URL('../src/web/table/Caja.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.caja__texto\s*\{[\s\S]*?min-width:\s*120px/);
    expect(css).toMatch(/\.caja__dictado \[role='alert'\]\s*\{[\s\S]*?position:\s*absolute/);
    expect(css).toMatch(/\.caja__dictado \[role='alert'\]\s*\{[\s\S]*?bottom:\s*calc\(100% \+ var\(--espacio-2\)\)/);
  });
});
