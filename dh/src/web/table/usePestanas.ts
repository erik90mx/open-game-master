// Estado de las pestañas de la mesa: hash, pelea y memoria de lectura.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  navegarHash,
  pestanaDeHash,
  pestanaVisible,
  type PestanaMesa,
} from './pestanas.ts';

function leerHash(): PestanaMesa | null {
  if (typeof window === 'undefined') return null;
  return pestanaDeHash(window.location.hash);
}

function useHashPestana(): [PestanaMesa | null, (pestana: PestanaMesa | null) => void] {
  const [pestana, setPestana] = useState<PestanaMesa | null>(() => leerHash());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const actualizar = (): void => {
      // oxlint-disable-next-line react/set-state-in-effect
      setPestana(leerHash());
    };
    window.addEventListener('popstate', actualizar);
    window.addEventListener('hashchange', actualizar);
    actualizar();
    return () => {
      window.removeEventListener('popstate', actualizar);
      window.removeEventListener('hashchange', actualizar);
    };
  }, []);

  return [pestana, setPestana];
}

export interface OpcionesPestanas {
  ancha: boolean;
  enCombate: boolean;
  disponibles: readonly PestanaMesa[];
}

export function usePestanas({ ancha, enCombate, disponibles }: OpcionesPestanas) {
  const [elegida, setElegida] = useHashPestana();
  const [enPelea, setEnPelea] = useState<PestanaMesa | null>(null);

  useEffect(() => {
    if (enCombate) return;
    // Al terminar la pelea se olvida lo elegido durante ella.
    // oxlint-disable-next-line react/set-state-in-effect
    setEnPelea((actual) => (actual === null ? actual : null));
  }, [enCombate]);

  const irAPestana = useCallback(
    (siguiente: PestanaMesa | null) => {
      if (ancha && enCombate) {
        setEnPelea(siguiente ?? 'battle');
        return;
      }
      if (typeof window === 'undefined') return;
      const url = `${window.location.pathname}${window.location.search}`;
      const accion = navegarHash(window.history, elegida, siguiente, url);
      if (accion !== 'nada') setElegida(siguiente);
    },
    [ancha, enCombate, elegida, setElegida],
  );

  const pestana = pestanaVisible({ elegida, ancha, enCombate, enPelea, disponibles });
  return { pestana, irAPestana };
}

/** Guarda y devuelve el desplazamiento de cada pestaña al volver a ella. */
export function useMemoriaPanel(pestana: PestanaMesa | null) {
  const ref = useRef<HTMLElement | null>(null);
  const posiciones = useRef(new Map<PestanaMesa, number>());
  const pendiente = useRef<PestanaMesa | null>(null);

  const guardar = useCallback(() => {
    const el = ref.current;
    if (!el || !pestana) return;
    const actual = el.scrollTop;
    if (pendiente.current === pestana) {
      const objetivo = posiciones.current.get(pestana) ?? 0;
      pendiente.current = null;
      if (Math.abs(actual - objetivo) < 1) return;
    }
    posiciones.current.set(pestana, actual);
  }, [pestana]);

  useLayoutEffect(() => {
    pendiente.current = pestana;
    const el = ref.current;
    if (!el || !pestana) return;
    const aplicar = (): void => {
      if (pendiente.current !== pestana) return;
      const objetivo = posiciones.current.get(pestana) ?? 0;
      const maximo = Math.max(0, el.scrollHeight - el.clientHeight);
      if (objetivo > maximo) return;
      pendiente.current = null;
      el.scrollTop = objetivo;
    };
    aplicar();
    const mutacion = new MutationObserver(aplicar);
    mutacion.observe(el, { childList: true, subtree: true });
    const tamano = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(aplicar);
    tamano?.observe(el);
    return () => {
      mutacion.disconnect();
      tamano?.disconnect();
    };
  }, [pestana]);

  return { panelRef: ref, alDesplazarPanel: guardar };
}
