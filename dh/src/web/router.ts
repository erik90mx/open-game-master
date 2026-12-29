// Rutas por historial bajo RUTA_BASE. El foco y la posición de lectura se cuidan aquí.
import { createElement, useEffect, useRef, useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { RUTA_BASE } from '../shared/ruta.ts';

export { RUTA_BASE };

export interface OpcionesNavegacion {
  replace?: boolean;
}

const oyentes = new Set<() => void>();
const posiciones = new Map<string, number>();
let ventanaInstalada: Window | undefined;
let restauracionProgramada = false;

function esExterna(destino: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(destino) || destino.startsWith('//');
}

/** Devuelve la ruta relativa a RUTA_BASE, siempre empezando con / */
export function normalizarRuta(path: string): string {
  let ruta = path.trim();
  if (!ruta) return '/';
  if (esExterna(ruta)) return ruta;
  const sinHash = ruta.split('#')[0] ?? '';
  const conQuery = sinHash.split('?')[0] ?? '';
  if (conQuery === RUTA_BASE) return '/';
  if (conQuery.startsWith(`${RUTA_BASE}/`)) {
    ruta = conQuery.slice(RUTA_BASE.length);
  } else {
    ruta = conQuery || '/';
  }
  if (!ruta.startsWith('/')) ruta = `/${ruta}`;
  ruta = ruta.replace(/\/{2,}/g, '/');
  if (ruta.length > 1) ruta = ruta.replace(/\/+$/, '');
  return ruta || '/';
}

/** Convierte una ruta de la app en la URL del navegador bajo RUTA_BASE. */
export function urlDe(path: string): string {
  if (esExterna(path)) return path;
  if (path.startsWith('?') || path.startsWith('#')) return `${RUTA_BASE}/${path}`;
  const corte = path.search(/[?#]/);
  const parteRuta = corte >= 0 ? path.slice(0, corte) : path;
  const sufijo = corte >= 0 ? path.slice(corte) : '';
  const base = normalizarRuta(parteRuta);
  return `${base === '/' ? `${RUTA_BASE}/` : `${RUTA_BASE}${base}`}${sufijo}`;
}

export function leerRuta(): string {
  if (typeof window === 'undefined' || !window.location) return '/';
  return normalizarRuta(window.location.pathname || '/');
}

function notificar(): void {
  for (const oyente of [...oyentes]) oyente();
}

function guardarPosicionActual(): void {
  if (typeof window === 'undefined') return;
  const ruta = leerRuta();
  const y = typeof window.scrollY === 'number' ? window.scrollY : 0;
  posiciones.set(ruta, y);
}

function desplazarA(y: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo(0, y);
  } catch {
    // Algunos entornos de prueba no implementan scrollTo.
  }
}

function programarRestauracion(ruta: string): void {
  if (restauracionProgramada) return;
  restauracionProgramada = true;
  const aplicar = (): void => {
    restauracionProgramada = false;
    desplazarA(posiciones.get(ruta) ?? 0);
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(aplicar);
  } else {
    setTimeout(aplicar, 0);
  }
}

export function enfocarTitulo(intentos = 0): void {
  if (typeof document === 'undefined') return;
  const titulo = document.querySelector<HTMLElement>('h1');
  if (titulo) {
    if (!titulo.hasAttribute('tabindex')) titulo.tabIndex = -1;
    try {
      titulo.focus({ preventScroll: true });
    } catch {
      titulo.focus();
    }
    return;
  }
  if (intentos >= 20) return;
  const siguiente = (): void => enfocarTitulo(intentos + 1);
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(siguiente);
  } else {
    setTimeout(siguiente, 16);
  }
}

function programarEnfoque(): void {
  if (typeof document === 'undefined') return;
  const siguiente = (): void => enfocarTitulo();
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(siguiente);
  } else {
    setTimeout(siguiente, 0);
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(siguiente);
  }
}

function instalar(): void {
  if (typeof window === 'undefined') return;
  if (ventanaInstalada === window) return;
  ventanaInstalada = window;

  try {
    if (window.history) window.history.scrollRestoration = 'manual';
  } catch {
    // Sin historial completo seguimos funcionando.
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('popstate', () => {
      const ruta = leerRuta();
      notificar();
      programarEnfoque();
      programarRestauracion(ruta);
    });

    window.addEventListener(
      'scroll',
      () => {
        guardarPosicionActual();
      },
      { passive: true },
    );
  }
}

function suscribir(oyente: () => void): () => void {
  instalar();
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

export function useRoute(): string {
  const ruta = useSyncExternalStore<string>(suscribir, leerRuta, leerRuta);
  const anterior = useRef(ruta);

  useEffect(() => {
    if (anterior.current !== ruta) {
      anterior.current = ruta;
      programarEnfoque();
    }
  }, [ruta]);

  return ruta;
}

const leerBusqueda = (): string => (typeof window === 'undefined' ? '' : window.location.search);

/** Lo que va tras el `?` de la dirección, con su signo. Cambia aunque la ruta sea la misma. */
export function useBusqueda(): string {
  return useSyncExternalStore<string>(suscribir, leerBusqueda, leerBusqueda);
}

export function go(path: string, opciones: OpcionesNavegacion = {}): void {
  if (typeof window === 'undefined') return;
  instalar();
  if (esExterna(path)) {
    if (window.location && typeof window.location.assign === 'function') window.location.assign(path);
    return;
  }

  guardarPosicionActual();
  const url = urlDe(path);
  const destino = normalizarRuta(path);
  const { replace = false } = opciones;

  if (replace) {
    window.history.replaceState(null, '', url);
  } else {
    window.history.pushState(null, '', url);
  }

  notificar();
  programarEnfoque();

  desplazarA(posiciones.get(destino) ?? 0);
  programarRestauracion(destino);
}

/** Coincide una ruta como /personajes/:id y devuelve sus parámetros o null. */
export function coincideRuta(patron: string, ruta: string): Record<string, string> | null {
  const partesPatron = normalizarRuta(patron).split('/').filter(Boolean);
  const partesRuta = normalizarRuta(ruta).split('/').filter(Boolean);
  if (partesPatron.length !== partesRuta.length) return null;
  const parametros: Record<string, string> = {};
  for (let i = 0; i < partesPatron.length; i += 1) {
    const partePatron = partesPatron[i] ?? '';
    const parteRuta = partesRuta[i] ?? '';
    if (partePatron.startsWith(':')) {
      if (!parteRuta) return null;
      parametros[partePatron.slice(1)] = decodeURIComponent(parteRuta);
    } else if (partePatron !== parteRuta) {
      return null;
    }
  }
  return parametros;
}

export interface EnlaceProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  replace?: boolean;
  ref?: Ref<HTMLAnchorElement>;
  children?: ReactNode;
}

export function Enlace({ to, replace, onClick, children, target, ...props }: EnlaceProps) {
  const externa = esExterna(to);
  const href = externa ? to : urlDe(to);

  const manejarClick = (evento: MouseEvent<HTMLAnchorElement>): void => {
    onClick?.(evento);
    if (evento.defaultPrevented) return;
    if (externa) return;
    if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
    if (target && target !== '_self') return;
    evento.preventDefault();
    go(to, { replace });
  };

  return createElement(
    'a',
    { href, target, onClick: manejarClick, ...props },
    children,
  );
}
