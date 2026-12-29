import { NotesPanel } from '@/app/campaigns/[campaignId]/NotesPanel';
import type { MiembroMotor, NotaMotor } from './datos.ts';
import { CargandoPanel, ErrorPanel, PanelMarco } from './Datos.tsx';

export interface PropsPanelNotas {
  campaignId: string;
  notas: NotaMotor[];
  miembros: MiembroMotor[];
  meUserId: string;
  steersStory: boolean;
  cargando: boolean;
  error: string | null;
  recargar: () => Promise<void>;
}

export function PanelNotas({
  campaignId,
  notas,
  miembros,
  meUserId,
  steersStory,
  cargando,
  error,
  recargar,
}: PropsPanelNotas) {
  return (
    <PanelMarco className="table-panel--notas" titulo="Notas">
      {error ? (
        <ErrorPanel mensaje={error} onReintentar={() => void recargar()} />
      ) : cargando && notas.length === 0 ? (
        <CargandoPanel texto="Cargando notas…" />
      ) : (
        <NotesPanel
          campaignId={campaignId}
          notes={notas}
          members={miembros}
          meUserId={meUserId}
          steersStory={steersStory}
          refreshNotes={recargar}
        />
      )}
    </PanelMarco>
  );
}
