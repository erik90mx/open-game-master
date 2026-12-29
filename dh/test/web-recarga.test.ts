import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { vigilarVersion } from '../src/web/recarga.ts';

const datos = new Map<string, string>();
const recarga = vi.fn();

function falla(): boolean {
  const evento = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(evento);
  return evento.defaultPrevented;
}

beforeEach(() => {
  datos.clear();
  recarga.mockClear();
  vi.useFakeTimers({ now: 1_000_000 });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('location', { reload: recarga });
  vi.stubGlobal('sessionStorage', {
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => void datos.set(clave, valor),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('pestaña abierta desde antes de una versión nueva', () => {
  test('recarga a la primera falla y no repite antes de un minuto', () => {
    vigilarVersion();
    expect(falla()).toBe(true);
    vi.advanceTimersByTime(59_999);
    expect(falla()).toBe(false);
    expect(recarga).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(falla()).toBe(true);
    expect(recarga).toHaveBeenCalledTimes(2);
  });

  test('sin dónde anotarlo no recarga, para no ciclarse', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('bloqueado');
      },
    });
    vigilarVersion();
    expect(falla()).toBe(false);
    expect(recarga).not.toHaveBeenCalled();
  });
});
