// Contenido del juego: una sola carga por visita y retratos por id.
import { useEffect, useSyncExternalStore } from 'react';
import type { Character, ContentPack } from '../../shared/types.ts';
import { indexContent } from '../../engine/content.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { getContent } from '../api.ts';

let indice: ContentIndex | null = null;
let retratos: Record<string, string[]> = {};
let carga: Promise<void> | null = null;
let fallo = false;
const oyentes = new Set<() => void>();
const oyentesContenido = new Set<() => void>();

function emitir(): void {
  for (const oyente of [...oyentes]) oyente();
}

function asegurarCarga(): void {
  if (indice || carga) return;
  carga = getContent()
    .then((datos) => {
      retratos = datos.retratos ?? {};
      const pack: ContentPack = {
        version: datos.version,
        classes: datos.classes,
        subclasses: datos.subclasses,
        ancestries: datos.ancestries,
        communities: datos.communities,
        cards: datos.cards,
        weapons: datos.weapons,
        armors: datos.armors,
        items: datos.items,
        beastforms: datos.beastforms,
        transformations: datos.transformations,
        adversaries: [],
        environments: [],
      };
      indice = indexContent(pack);
      for (const oyente of [...oyentesContenido]) oyente();
    })
    .catch(() => {
      // Si falla, la próxima pantalla que monte puede intentar de nuevo.
      carga = null;
      fallo = true;
      for (const oyente of [...oyentesContenido]) oyente();
    })
    .finally(() => {
      if (indice) emitir();
    });
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

function leer(): ContentIndex | null {
  return indice;
}

export function useContent(): ContentIndex | null {
  const valor = useSyncExternalStore(suscribir, leer, () => null);
  useEffect(() => {
    asegurarCarga();
  }, []);
  return valor;
}

export function indiceDeContenido(): ContentIndex | null {
  return indice;
}

/** Ya llegó, o ya se sabe que no: quien espera al contenido puede seguir. */
export function contenidoListo(): boolean {
  if (!fallo) asegurarCarga();
  return indice !== null || fallo;
}

export function suscribirContenido(oyente: () => void): () => void {
  oyentesContenido.add(oyente);
  return () => {
    oyentesContenido.delete(oyente);
  };
}


export function retratosDe(id: string): string[] {
  const lista = retratos[id];
  return lista ? [...lista] : [];
}

export function retratoDe(character: Pick<Character, 'portrait' | 'classId'>): string | null {
  if (character.portrait) return character.portrait;
  return retratosDe(character.classId)[0] ?? null;
}
