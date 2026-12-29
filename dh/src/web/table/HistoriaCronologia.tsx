import { TimelinePanel } from '@/app/campaigns/[campaignId]/TimelinePanel';
import { useMesa } from '../store/mesa.tsx';
import { claveRefresco } from './pestanas.ts';
import { PanelMarco } from './Datos.tsx';

export function HistoriaCronologia() {
  const { id, view } = useMesa();
  return (
    <PanelMarco className="table-panel--cronologia" titulo="Cronología">
      <TimelinePanel campaignId={id} refreshKey={claveRefresco(view ?? null)} />
    </PanelMarco>
  );
}
