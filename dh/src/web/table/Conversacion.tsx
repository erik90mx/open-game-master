import { memo } from 'react';
import { MessageItem, type MensajeMotor, type Reparto } from '@/app/campaigns/[campaignId]/MessageItem';
import type { CampaignView, Message } from '../../shared/types.ts';
import { retratosDe } from '../store/content.ts';
import { useVoice } from '../store/me.ts';
import { BotonVoz } from './BotonVoz.tsx';

const vacio = new Map<string, never>();
const medios = {};

/** Un solo reparto por vista. Del diario solo salen los nombres y retratos públicos. */
export function repartoDe(view: CampaignView | null, usuario?: string, galeriaLista = true) {
  const sheets = (view?.characters ?? []).map(({ character: pj }) => ({
    id: pj.id,
    userId: pj.userId,
    name: pj.name,
    portrait: pj.portrait ? { url: pj.portrait } : null,
    plate: galeriaLista ? retratosDe(pj.classId)[0] ?? null : null,
  }));
  const cast = (view?.journal ?? [])
    .filter((nota) => nota.kind === 'npc' && !nota.secret && nota.title.trim())
    .map(({ id, title, portrait }) => ({ kind: 'npc' as const, id, name: title.trim(), portraitUrl: portrait }));
  const reparto: Reparto = {
    sheets,
    sheetsById: new Map(sheets.map((pj) => [pj.id, pj])),
    membersById: new Map((view?.members ?? []).map(({ userId, name, avatar }) => [
      userId, { name, avatar: avatar ? { url: avatar } : null },
    ])),
    cast,
  };
  return { reparto, usuario, id: view?.id ?? '' };
}

type Intervencion =
  | { mensaje: Message; borrador?: never }
  | { mensaje?: never; borrador: string };

/** El borrador y el turno guardado pasan por la misma fila de la mesa de 5e. */
export const Conversacion = memo(function Conversacion({
  mensaje, borrador, mesa,
}: Intervencion & { mesa: ReturnType<typeof repartoDe> }) {
  const hayVoz = useVoice();
  const enVivo = !mensaje;
  const dj = enVivo || mensaje.kind === 'gm';
  const texto = mensaje ? mensaje.text : borrador;
  const linea: MensajeMotor = {
    id: mensaje?.id ?? 'borrador',
    authorType: dj ? 'dm' : 'player',
    userId: mensaje?.userId ?? null,
    characterId: mensaje?.characterId ?? null,
    aside: mensaje?.kind === 'aside',
    draft: enVivo,
    voice: hayVoz && dj && mensaje && texto.trim() ? <BotonVoz id={mensaje.id} /> : null,
    content: texto,
  };
  return (
    <MessageItem
      {...mesa.reparto}
      message={linea}
      campaignId={mesa.id}
      mine={linea.userId === mesa.usuario}
      canRetryTurn={false}
      canIllustrate={false}
      blocked={false}
      rollsById={vacio}
      locationsById={vacio}
      mediaStatus={medios}
    />
  );
});
