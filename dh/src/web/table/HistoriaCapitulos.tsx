import { StoryPanel } from '@/app/campaigns/[campaignId]/StoryPanel';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { useCapitulos } from './datos.ts';
import { claveRefresco } from './pestanas.ts';
import { CargandoPanel, ErrorPanel, PanelMarco } from './Datos.tsx';

export function HistoriaCapitulos() {
  const { id, store, view } = useMesa();
  const side = useSlice(store, (estado) => estado.side);
  const { datos, cargando, error, recargar } = useCapitulos(id, side, claveRefresco(view ?? null));
  if (error) {
    return (
      <PanelMarco className="table-panel--capitulos" titulo="Capítulos">
        <ErrorPanel mensaje={error} onReintentar={() => void recargar()} />
      </PanelMarco>
    );
  }
  if (cargando && datos.length === 0) {
    return (
      <PanelMarco className="table-panel--capitulos" titulo="Capítulos">
        <CargandoPanel texto="Cargando capítulos…" />
      </PanelMarco>
    );
  }
  return (
    <PanelMarco className="table-panel--capitulos" titulo="Capítulos">
      <StoryPanel campaignId={id} chapters={datos} steersStory={false} />
    </PanelMarco>
  );
}
