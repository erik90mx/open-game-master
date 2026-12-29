// El tema del motor visto desde DH. Tamaño y tipo de letra se guardan con las claves del
// 5e, así que elegirlos en un juego vale para los dos. Los colores no se eligen: cada
// juego lleva su ropa.
import { useSyncExternalStore } from 'react';
import { layMotionRoot } from '@/lib/effects-mode';
import { readStored, writeStored } from '@/lib/safe-storage';

export type Lettering = 'book' | 'plain';
export const UI_SCALE_MIN = 0.9;
export const UI_SCALE_MAX = 1.5;
const TAMANO = 'odm.ui-scale';
const LETRA = 'odm.lettering';

let panelAbierto = false;
const leePanel = (): boolean => panelAbierto;
const oyentes = new Set<() => void>();
function avisa(): void {
  for (const oyente of [...oyentes]) oyente();
}
function suscribe(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

const leeTamano = (): number => {
  const valor = Number(readStored(TAMANO)) || 1;
  return Math.round(Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, valor)) * 100) / 100;
};
const leeLetra = (): Lettering => (readStored(LETRA) === 'plain' ? 'plain' : 'book');

/** Viste `<html>` con lo elegido. `main.tsx` la llama antes de pintar. */
export function aplicaTema(): void {
  const raiz = document.documentElement;
  const tamano = leeTamano();
  raiz.style.fontSize = tamano === 1 ? '' : `${tamano * 100}%`;
  raiz.style.setProperty('--ui-scale', String(tamano));
  if (leeLetra() === 'plain') raiz.dataset.lettering = 'plain';
  else delete raiz.dataset.lettering;
  if (tamano >= 1.2) raiz.dataset.letra = 'grande';
  else delete raiz.dataset.letra;
  layMotionRoot();
  avisa();
}

export function writeUiScale(tamano: number): void {
  writeStored(TAMANO, tamano === 1 ? null : String(tamano));
  aplicaTema();
}

export function writeLettering(letra: Lettering): void {
  writeStored(LETRA, letra === 'book' ? null : letra);
  aplicaTema();
}

export function useThemePrefs() {
  return {
    scale: useSyncExternalStore(suscribe, leeTamano, leeTamano),
    lettering: useSyncExternalStore(suscribe, leeLetra, leeLetra),
  };
}

export function setThemePanelOpen(abierto: boolean): void {
  panelAbierto = abierto;
  avisa();
}

export function useThemePanel() {
  return { open: useSyncExternalStore(suscribe, leePanel, leePanel) };
}

// Lo que se elija en otra pestaña, aunque sea del 5e, se ve aquí al momento.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (evento) => {
    if (evento.key === null || evento.key === TAMANO || evento.key === LETRA) aplicaTema();
  });
}
