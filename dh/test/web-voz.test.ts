import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const estado = vi.hoisted(() => ({
  id: 'mesa',
  playingMessageId: null as string | null,
  playbackFailure: null as string | null,
  calls: [] as string[],
}));

vi.mock('../src/web/store/mesa.tsx', () => ({
  useMesa: () => ({
    id: estado.id,
    voz: {
      playingMessageId: estado.playingMessageId,
      playbackFailure: estado.playbackFailure,
      play: (id: string, url: string) => {
        estado.calls.push(`play:${id}:${url}`);
      },
      stop: () => {
        estado.calls.push('stop');
      },
    },
  }),
}));

import { BotonVoz } from '../src/web/table/BotonVoz.tsx';

beforeEach(() => {
  estado.playingMessageId = null;
  estado.playbackFailure = null;
  estado.calls.length = 0;
});

describe('BotonVoz', () => {
  test('quieto: ofrece leer en voz alta', () => {
    const html = renderToStaticMarkup(createElement(BotonVoz, { id: 'm1' }));
    expect(html).toContain('aria-label="Leer en voz alta"');
    expect(html).toContain('lucide-volume-2');
    expect(html).not.toContain('Detener la lectura');
    expect(html).not.toContain('La voz no está disponible ahora.');
  });

  test('sonando: ofrece detener la lectura', () => {
    estado.playingMessageId = 'm1';
    const html = renderToStaticMarkup(createElement(BotonVoz, { id: 'm1' }));
    expect(html).toContain('aria-label="Detener la lectura"');
    expect(html).toContain('lucide-square');
    expect(html).not.toContain('Leer en voz alta');
    expect(html).not.toContain('role="status"');
  });

  test('fallo: muestra el aviso con role status', () => {
    estado.playbackFailure = 'm1';
    const html = renderToStaticMarkup(createElement(BotonVoz, { id: 'm1' }));
    expect(html).toContain('La voz no está disponible ahora.');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Leer en voz alta"');
  });
});
