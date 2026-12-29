// Las páginas que existen en los dos juegos, para que los enlaces del motor se queden en DH.
import { RUTA_BASE } from '../shared/ruta.ts';

const PARES = [
  ['/', '/'],
  ['/characters', '/personajes'],
  ['/rulebook', '/reglas'],
  ['/reference', '/reglas'],
  ['/settings', '/ajustes'],
  ['/admin', '/panel'],
  ['/friends', '/amigos'],
] as const;

/** Lo que sigue a `base` en `ruta` (subruta, `?` o `#`), o null si es otra página. */
function resto(ruta: string, base: string): string | null {
  if (!ruta.startsWith(base)) return null;
  const sigue = ruta.slice(base.length);
  return sigue === '' || '?#'.includes(sigue[0]) || (base !== '/' && sigue[0] === '/') ? sigue : null;
}

/** La ruta de DH para un enlace del motor, o null si es de otro juego o de otro sitio. */
export function aDh(href: string): string | null {
  const propia = resto(href, RUTA_BASE);
  if (propia !== null) return propia.startsWith('/') ? propia : `/${propia}`;
  for (const [suya, nuestra] of PARES) {
    const sigue = resto(href, suya);
    if (sigue !== null) return nuestra + sigue;
  }
  return null;
}

/** Cómo llama el motor a una ruta de DH. Las que solo existen aquí quedan igual. */
export function deDh(ruta: string): string {
  for (const [suya, nuestra] of PARES) {
    const sigue = resto(ruta, nuestra);
    if (sigue !== null) return suya + sigue;
  }
  return ruta;
}
