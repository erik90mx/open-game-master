// La casilla marcada de un intento por llegar lejos: la comparten el tablero,
// que la marca, y la caja, que la envía una sola vez con el mensaje.
import { useSyncExternalStore } from 'react';
import type { Square } from '../../shared/types.ts';

export interface IntencionCasilla {
  id: number;
  square: Square;
  texto: string;
}

let actual: IntencionCasilla | null = null;
let siguienteId = 1;
const oyentes = new Set<() => void>();

function emitir(): void {
  for (const oyente of [...oyentes]) oyente();
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

export function marcarCasilla(square: Square, texto = 'Corro hasta ahí'): IntencionCasilla {
  actual = { id: siguienteId, square: { x: square.x, y: square.y }, texto };
  siguienteId += 1;
  emitir();
  return actual;
}

export function quitarCasilla(): void {
  if (!actual) return;
  actual = null;
  emitir();
}

export function leerIntencion(): IntencionCasilla | null {
  return actual;
}

export function useIntencionCasilla(): IntencionCasilla | null {
  return useSyncExternalStore(suscribir, leerIntencion, () => null);
}
