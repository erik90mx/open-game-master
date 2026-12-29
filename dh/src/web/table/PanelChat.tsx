import { SideChatPanel } from '@/app/campaigns/[campaignId]/SideChatPanel';
import type { HiloLateral, MiembroMotor } from './datos.ts';
import { CargandoPanel, ErrorPanel, PanelMarco } from './Datos.tsx';

const SIN_PETICION = null;
const NADA = () => undefined;

export interface PropsPanelChat {
  campaignId: string;
  miembros: MiembroMotor[];
  meUserId: string;
  hilos: HiloLateral[];
  cargando: boolean;
  error: string | null;
  recargar: () => Promise<void>;
}

export function PanelChat({
  campaignId,
  miembros,
  meUserId,
  hilos,
  cargando,
  error,
  recargar,
}: PropsPanelChat) {
  return (
    <PanelMarco className="table-panel--chat" titulo="Chat">
      {error ? (
        <ErrorPanel mensaje={error} onReintentar={() => void recargar()} />
      ) : cargando && hilos.length === 0 ? (
        <CargandoPanel texto="Cargando chat…" />
      ) : (
        <SideChatPanel
          campaignId={campaignId}
          members={miembros}
          meUserId={meUserId}
          threads={hilos}
          refreshSideChat={recargar}
          openThreadRequest={SIN_PETICION}
          onOpenHandled={NADA}
        />
      )}
    </PanelMarco>
  );
}
