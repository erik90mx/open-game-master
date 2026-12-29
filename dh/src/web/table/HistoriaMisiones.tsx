import { QuestsPanel } from '@/app/campaigns/[campaignId]/QuestsPanel';
import { useMesa } from '../store/mesa.tsx';
import { claveRefresco } from './pestanas.ts';
import { PanelMarco } from './Datos.tsx';

export function HistoriaMisiones() {
  const { id, view } = useMesa();
  return (
    <PanelMarco className="table-panel--misiones" titulo="Misiones">
      <QuestsPanel
        campaignId={id}
        steersStory={false}
        refreshKey={claveRefresco(view ?? null)}
        storyVersion={0}
      />
    </PanelMarco>
  );
}
