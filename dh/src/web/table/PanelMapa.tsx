import { lazy, Suspense, useEffect, useState } from 'react';
import { OverworldPanel } from '@/app/campaigns/[campaignId]/OverworldPanel';
import { SHOW_PLACE_EVENT, type ShowPlaceDetail } from '@/lib/overworld/places';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { fraseLugar, ordenarLugares, useLugares } from './datos.ts';
import { ErrorPanel, PanelMarco } from './Datos.tsx';
import { claveRefresco } from './pestanas.ts';
import './PanelMapa.css';

const CodexEntrySheet = lazy(() =>
  import('@/app/campaigns/[campaignId]/CodexEntrySheet').then((modulo) => ({ default: modulo.CodexEntrySheet })),
);

type Ficha = { kind: 'place' | 'person'; id: string };

export function PanelMapa() {
  const { id, store, view } = useMesa();
  const side = useSlice(store, (estado) => estado.side);
  const clave = claveRefresco(view ?? null);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const { datos, error, recargar } = useLugares(id, side, clave);
  const lugares = ordenarLugares(datos);

  useEffect(() => {
    const mostrar = (evento: Event) => {
      const detalle = (evento as CustomEvent<Partial<ShowPlaceDetail>>).detail;
      if (!detalle || detalle.campaignId !== id || typeof detalle.locationId !== 'string') return;
      setFicha({ kind: 'place', id: detalle.locationId });
    };
    window.addEventListener(SHOW_PLACE_EVENT, mostrar);
    return () => window.removeEventListener(SHOW_PLACE_EVENT, mostrar);
  }, [id]);

  return (
    <PanelMarco className="table-panel--mapa" titulo="Mapa">
      <OverworldPanel
        campaignId={id}
        genre={view?.frame || 'libre'}
        steersStory={false}
        visible
        placesKey={clave}
        livingVersion={0}
      />
      {error ? <ErrorPanel mensaje={error} onReintentar={() => void recargar()} /> : null}
      {lugares.length > 0 ? (
        <section className="mapa-lugares" aria-labelledby="mapa-lugares-titulo">
          <h3 id="mapa-lugares-titulo" className="mapa-lugares__titulo">Lugares</h3>
          <ul className="mapa-lugares__lista">
            {lugares.map((lugar) => (
              <li key={lugar.id}>
                <button
                  type="button"
                  className={`mapa-lugar${lugar.isCurrent ? ' mapa-lugar--actual' : ''}`}
                  onClick={() => setFicha({ kind: 'place', id: lugar.id })}
                >
                  <span className="mapa-lugar__nombre">{lugar.name}</span>
                  <span className="mapa-lugar__frase">{fraseLugar(lugar)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Suspense fallback={null}>
        <CodexEntrySheet
          campaignId={id}
          steersStory={false}
          picturesOn={false}
          open={ficha}
          onOpen={(siguiente) => setFicha(siguiente)}
          refreshKey={clave}
          onChanged={() => undefined}
          onRenamed={() => undefined}
        />
      </Suspense>
    </PanelMarco>
  );
}
