// Sesión actual: undefined mientras carga, null sin sesión, User con sesión.
import { useEffect, useSyncExternalStore } from 'react';
import type { Me, User } from '../../shared/types.ts';
import { getMe } from '../api.ts';

let estado: Me | undefined;
let fallo = false;
let carga: Promise<void> | null = null;
const oyentes = new Set<() => void>();

function emitir(): void {
  for (const oyente of [...oyentes]) oyente();
}

function pide(fresco: boolean): Promise<void> {
  const esta: Promise<void> = getMe(fresco)
    .then(
      (respuesta) => {
        if (carga !== esta) return;
        estado = respuesta;
        fallo = false;
      },
      () => {
        // Sin respuesta no se sabe quién es: se conserva lo que había y se ofrece reintentar.
        if (carga === esta) fallo = true;
      },
    )
    .finally(() => {
      if (carga !== esta) return;
      carga = null;
      emitir();
    });
  carga = esta;
  return esta;
}

function cargar(): void {
  if (estado === undefined && !carga && !fallo) void pide(false);
}

/** Vuelve a preguntar quién es, sin la copia que guarda el servidor. */
export function refrescaMe(): Promise<void> {
  return pide(true);
}

/** La persona cerró sesión en esta página: no hace falta preguntarlo. */
export function cierraSesionLocal(): void {
  carga = null;
  fallo = false;
  estado = { user: null, voice: estado?.voice ?? false };
  emitir();
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

const leerUsuario = (): User | null | undefined => estado?.user;
const leerVoz = (): boolean => estado?.voice ?? false;
const leerFallo = (): boolean => fallo && estado === undefined;

export function useMe(): User | null | undefined {
  const valor = useSyncExternalStore(suscribir, leerUsuario, leerUsuario);
  useEffect(cargar, []);
  return valor;
}

/** No se pudo saber quién es: ni con sesión ni sin ella. */
export function useMeFallo(): boolean {
  return useSyncExternalStore(suscribir, leerFallo, leerFallo);
}

export function useVoice(): boolean {
  const valor = useSyncExternalStore(suscribir, leerVoz, leerVoz);
  useEffect(cargar, []);
  return valor;
}
