import { lazy, Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import { MeLoadProblem } from '@/components/MeLoadProblem';
import { ConfirmHost } from '@/components/ui/ConfirmDialog';
import { useThemePanel } from '../puertos/tema.ts';
import { coincideRuta, Enlace, useRoute } from './router.ts';
import { Avisos } from './kit/Avisos.tsx';
import { Cabecera } from './kit/Cabecera.tsx';
import { Cargando } from './kit/Cargando.tsx';
import { Red } from './kit/Red.tsx';
import { Vacio } from './kit/Vacio.tsx';
import { refrescaMe, useMe, useMeFallo } from './store/me.ts';
import './App.css';

const Entrar = lazy(() => import('./pages/Entrar.tsx'));
const CambiarPassword = lazy(() => import('./pages/Entrar.tsx').then((m) => ({ default: m.CambiarPassword })));
const Inicio = lazy(() => import('./pages/Inicio.tsx'));
const NuevaPartida = lazy(() => import('./pages/NuevaPartida.tsx'));
const Partida = lazy(() => import('./pages/Partida.tsx'));
const Unirme = lazy(() => import('./pages/Unirme.tsx'));
const Personajes = lazy(() => import('./pages/Personajes.tsx'));
const Personaje = lazy(() => import('./pages/Personaje.tsx'));
const CrearPersonaje = lazy(() => import('./pages/CrearPersonaje.tsx'));
const SubirNivel = lazy(() => import('./pages/SubirNivel.tsx'));
const Libro = lazy(() => import('./libro/Libro.tsx').then((m) => ({ default: m.LibroPagina })));
const ThemePanel = lazy(() => import('@/components/ThemePanel').then((m) => ({ default: m.ThemePanel })));
const Ajustes = lazy(() => import('./pages/Cuenta.tsx').then((m) => ({ default: m.Ajustes })));
const Panel = lazy(() => import('./pages/Cuenta.tsx').then((m) => ({ default: m.Panel })));
const Amigos = lazy(() => import('./pages/Cuenta.tsx').then((m) => ({ default: m.Amigos })));

function vistaDeRuta(ruta: string): ReactNode {
  if (ruta === '/') return <Inicio />;
  if (ruta === '/nueva') return <NuevaPartida />;
  if (coincideRuta('/partida/:id', ruta)) return <Partida />;
  if (coincideRuta('/unirme/:code', ruta)) return <Unirme />;
  if (ruta === '/personajes') return <Personajes />;
  if (ruta === '/personajes/nuevo') return <CrearPersonaje />;
  if (coincideRuta('/personajes/:id/nivel', ruta)) return <SubirNivel />;
  if (coincideRuta('/personajes/:id', ruta)) return <Personaje />;
  if (ruta === '/reglas') return <Libro />;
  if (ruta === '/ajustes') return <Ajustes />;
  if (ruta === '/panel') return <Panel />;
  if (ruta === '/amigos') return <Amigos />;
  return (
    <div className="app__pagina">
      <Vacio
        titulo="Página no encontrada"
        accion={
          <Enlace to="/" className="boton boton--principal">
            Ir al inicio
          </Enlace>
        }
      >
        Revisa la dirección o vuelve al inicio.
      </Vacio>
    </div>
  );
}

function sinCabecera(ruta: string): boolean {
  return ruta === '/reglas' || ruta.startsWith('/reglas/') || coincideRuta('/partida/:id', ruta) !== null;
}

/** Las páginas del motor traen su propio <main>. */
const DEL_MOTOR = new Set(['/ajustes', '/panel', '/amigos']);

export function App() {
  const ruta = useRoute();
  const { open } = useThemePanel();
  const [aparienciaVista, setAparienciaVista] = useState(open);
  if (open && !aparienciaVista) setAparienciaVista(true);
  const me = useMe();
  const fallo = useMeFallo();
  const conCabecera = !sinCabecera(ruta);
  const Principal = me && DEL_MOTOR.has(ruta) ? 'div' : 'main';

  let contenido: ReactNode;
  if (fallo) {
    contenido = (
      <div className="app__pagina app__problema">
        <MeLoadProblem error="network" onRetry={() => void refrescaMe()} />
      </div>
    );
  } else if (me === undefined) {
    contenido = <Cargando />;
  } else if (me === null) {
    contenido = <Entrar />;
  } else if (me.mustChangePassword) {
    contenido = <CambiarPassword />;
  } else {
    contenido = (
      <Red key={ruta} tipo="pagina" resetKeys={[ruta]}>
        <Suspense fallback={<Cargando />}>{vistaDeRuta(ruta)}</Suspense>
      </Red>
    );
  }

  return (
    <div className={`app${conCabecera ? ' app--con-cabecera' : ''}`}>
      {conCabecera ? <Cabecera /> : null}
      <Principal className="app__principal">
        <Suspense fallback={<Cargando />}>{contenido}</Suspense>
      </Principal>
      <Avisos />
      <ConfirmHost />
      {aparienciaVista ? (
        <Suspense fallback={null}>
          <ThemePanel />
        </Suspense>
      ) : null}
    </div>
  );
}

export default App;
