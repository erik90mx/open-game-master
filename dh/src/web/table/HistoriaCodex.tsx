import { CodexPanel } from '@/app/campaigns/[campaignId]/CodexPanel';
import { useMesa } from '../store/mesa.tsx';
import { claveRefresco } from './pestanas.ts';
import { PanelMarco } from './Datos.tsx';

export function HistoriaCodex() {
  const { id, view } = useMesa();
  return (
    <PanelMarco className="table-panel--codex" titulo="Códice">
      <CodexPanel
        campaignId={id}
        steersStory={false}
        refreshKey={claveRefresco(view ?? null)}
        picturesOn={false}
      />
    </PanelMarco>
  );
}
