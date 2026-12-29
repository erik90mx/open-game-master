// Abre una opción concreta de la mano con su blanco ya puesto desde la hoja
// de un adversario.
import { useSyncExternalStore } from 'react';

export interface AperturaMano {
  id: number;
  clave: string;
  blanco: string | null;
}

let actual: AperturaMano | null = null;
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

export function abrirOpcionMano(clave: string, blanco?: string | null): void {
  actual = { id: siguienteId, clave, blanco: blanco ?? null };
  siguienteId += 1;
  emitir();
}

export function cerrarOpcionMano(): void {
  if (!actual) return;
  actual = null;
  emitir();
}

export function useAperturaMano(): AperturaMano | null {
  return useSyncExternalStore(suscribir, () => actual, () => null);
}
