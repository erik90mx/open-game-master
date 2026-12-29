import { lazy, Suspense, useEffect } from 'react';
import type { ReactNode } from 'react';
import '../../puertos/textos-cuenta.ts';
import { CapacidadesReales } from '../../puertos/capacidades.ts';
import { Cargando } from '../kit/Cargando.tsx';
import { refrescaMe } from '../store/me.ts';
import '../styles/cuenta.css';

const PaginaAjustes = lazy(() => import('@/app/settings/page'));
const PaginaPanel = lazy(() => import('@/app/admin/page'));
const PaginaAmigos = lazy(() => import('@/app/friends/page'));

function Marco({ children }: { children: ReactNode }) {
  return (
    <CapacidadesReales>
      <div className="motor cuenta">
        <Suspense fallback={<Cargando />}>{children}</Suspense>
      </div>
    </CapacidadesReales>
  );
}

export function Ajustes() {
  // Al salir, el retrato que se cambió aquí se vuelve a pedir para el travesaño y el resto.
  useEffect(() => () => void refrescaMe(), []);
  return (
    <Marco>
      <PaginaAjustes />
    </Marco>
  );
}

export function Panel() {
  return (
    <Marco>
      <PaginaPanel />
    </Marco>
  );
}

export function Amigos() {
  return (
    <Marco>
      <PaginaAmigos />
    </Marco>
  );
}
