// Sustituto mínimo de next/navigation para la mesa.
import { useMemo } from 'react';
import { go, useBusqueda, useRoute } from '../web/router.ts';
import { aDh, deDh } from './rutas.ts';

export function useSearchParams(): URLSearchParams {
  const busqueda = useBusqueda();
  return useMemo(() => new URLSearchParams(busqueda), [busqueda]);
}

export function usePathname(): string {
  return deDh(useRoute());
}

const SIN_PARAMETROS = {};
export function useParams<T extends Record<string, string | string[]> = Record<string, string>>(): T {
  return SIN_PARAMETROS as T;
}

function ve(url: string, replace: boolean): void {
  const ruta = aDh(url);
  if (ruta === null) window.location.assign(url);
  else go(ruta, { replace });
}

// Siempre el mismo objeto: el motor lo pone en dependencias de efectos.
const ROUTER = {
  push: (url: string) => ve(url, false),
  replace: (url: string) => ve(url, true),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => window.location.reload(),
  prefetch: () => undefined,
};
export function useRouter() {
  return ROUTER;
}
