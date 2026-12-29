import { FactsPanel } from '@/app/campaigns/[campaignId]/FactsPanel';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { useHechos } from './datos.ts';
import { claveRefresco } from './pestanas.ts';
import { CargandoPanel, ErrorPanel, PanelMarco } from './Datos.tsx';

export function HistoriaHechos() {
  const { id, store, view } = useMesa();
  const side = useSlice(store, (estado) => estado.side);
  const { datos, cargando, error, recargar } = useHechos(id, side, claveRefresco(view ?? null));
  return (
    <PanelMarco className="table-panel--hechos" titulo="Hechos">
      {error ? (
        <ErrorPanel mensaje={error} onReintentar={() => void recargar()} />
      ) : cargando && datos.length === 0 ? (
        <CargandoPanel texto="Cargando hechos…" />
      ) : (
        <FactsPanel campaignId={id} facts={datos} steersStory={false} refreshFacts={recargar} />
      )}
    </PanelMarco>
  );
}
