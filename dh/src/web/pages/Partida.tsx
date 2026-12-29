import '../../puertos/textos-mesa.ts';
import { useEffect, useRef } from 'react';
import { avisar } from '../kit/Avisos.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Cargando } from '../kit/Cargando.tsx';
import { Vacio } from '../kit/Vacio.tsx';
import { coincideRuta, go, useRoute } from '../router.ts';
import { MesaProvider, useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import Mesa from '../table/Mesa.tsx';
import Sala from './Sala.tsx';

function Contenido() {
  const { view, store } = useMesa();
  const error = useSlice(store, (estado) => estado.error);
  const tuvoVista = useRef(false);
  const avisado = useRef(false);
  useEffect(() => {
    if (view) tuvoVista.current = true;
  }, [view]);
  useEffect(() => {
    if (tuvoVista.current && error?.status === 404 && !avisado.current) {
      avisado.current = true;
      avisar('Ya no estás en esa partida.');
      go('/', { replace: true });
    }
  }, [error]);
  if (!view && error?.status === 404) {
    return (
      <div style={{ padding: 'var(--orilla)' }}>
        <Vacio
          titulo="Esta partida ya no existe o no eres parte de ella."
          accion={
            <Boton variante="principal" onClick={() => go('/')}>
              Ir al inicio
            </Boton>
          }
        />
      </div>
    );
  }
  if (!view) return <Cargando texto="Cargando la partida…" />;
  if (view.status === 'lobby' || view.status === 'preparing') return <Sala />;
  if (view.status === 'playing' || view.status === 'finished') return <Mesa />;
  return <Cargando />;
}

export default function Partida() {
  const ruta = useRoute();
  const parametros = coincideRuta('/partida/:id', ruta);
  const id = parametros?.id ?? '';
  if (!id) {
    return (
      <section>
        <h1>Partida</h1>
      </section>
    );
  }
  return (
    <MesaProvider key={id} id={id}>
      <Contenido />
    </MesaProvider>
  );
}
