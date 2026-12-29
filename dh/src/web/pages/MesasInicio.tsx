import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { ContinueHero, RecapPanel, ScreenBackdrop } from '@/app/home/ContinueHero';
import { YourTables } from '@/app/home/CampaignList';
import { pickContinue } from '@/app/home/types';
import { ThemeOrnaments } from '@/components/ThemeOrnaments';
import type { ContextMenuItem } from '@/components/ui/ContextMenu';
import type { CampaignCard } from '../../shared/types.ts';
import { BotonIcono } from '../kit/index.ts';
import { go } from '../router.ts';
import { listaNombres, turnLabel } from '../textos.ts';
import './MesasInicio.css';

interface Props {
  cards: CampaignCard[];
  userId: string;
  canCreate: boolean;
  deletingId: string | null;
  onRename: (card: CampaignCard) => void;
  onDelete: (card: CampaignCard) => void;
}

function grupo(card: CampaignCard) {
  const propio = card.members.find((m) => m.isMe);
  const otros = listaNombres(card.members.filter((m) => !m.isMe).map((m) =>
    m.characterName ? `${m.characterName} (${m.name})` : m.name,
  ));
  return (
    <>
      {propio?.characterName ? (
        <span>Juegas como <strong>{propio.characterName}</strong> · Nivel {propio.level}</span>
      ) : <span>Aún no tienes personaje</span>}
      {otros && <span>Con {otros}</span>}
    </>
  );
}

// Los componentes de Open Game Master reciben la vista de inicio, nunca una
// ficha completa. Una sala cuenta a quienes ya eligieron personaje.
function mesaDe(card: CampaignCard, { onRename, onDelete, deletingId }: Props) {
  const title = card.title || 'Partida sin título';
  const preparing = card.status === 'preparing';
  const lobby = card.status === 'lobby' || preparing;
  const ended = card.status === 'finished';
  const own = card.members.find((m) => m.isMe);
  const location = [...new Set([card.scene.title.trim(), card.scene.place.trim()])].filter(Boolean).join(' · ');
  const image = card.scene.image || card.cover;
  // Una tirada puede ser más reciente que la narración. Cambiar el título
  // también actualiza la mesa, pero no cuenta como una sesión nueva.
  const playedAt = card.recap && card.recap.at > card.lastActivityAt ? card.recap.at : card.lastActivityAt;
  const menu: ContextMenuItem[] = [
    { id: 'open', label: 'Abrir partida', glyph: 'tab-campaigns', onSelect: () => go(`/partida/${card.id}`) },
  ];
  const rename = () => onRename(card);
  const borrar = () => onDelete(card);
  const busy = deletingId === card.id;
  if (card.isOwner) {
    menu.push(
      { id: 'rename', label: 'Cambiar título', glyph: 'ui-edit', onSelect: rename },
      { id: 'delete', label: 'Borrar partida', glyph: 'ui-delete', onSelect: borrar, tone: 'danger', disabled: busy },
    );
  }

  return {
    id: card.id,
    title,
    status: ended ? 'ended' : lobby ? 'lobby' : 'active',
    updatedAt: lobby || ended ? card.updatedAt : playedAt,
    cover: image ? { url: image } : null,
    genre: 'high-fantasy',
    description: turnLabel(card),
    playerCount: card.members.filter((m) => m.characterName).length,
    maxPlayers: card.members.length,
    glance: {
      chapter: lobby ? null : { index: card.chapter.number, title: card.chapter.title },
      sceneImage: card.scene.image,
      recap: preparing ? 'El DJ está preparando la primera escena del grupo.' : card.recap?.text,
      recapAt: lobby || ended ? null : playedAt,
      faces: card.members.flatMap((m) => {
        const url = m.portrait || m.avatar;
        return url ? [{ name: m.characterName || m.name, url }] : [];
      }),
    },
    partyLine: grupo(card),
    recapTitle: lobby ? 'En la sala' : ended ? 'El final de la historia' : 'Donde lo dejamos',
    location: lobby ? '' : location,
    details: lobby ? [] : [`Sesión ${card.sessionNumber}`, turnLabel(card)],
    badge: preparing ? 'Preparando' : undefined,
    meta: [lobby ? '' : `Capítulo ${card.chapter.number}`, own?.characterName || 'Sin personaje'].filter(Boolean).join(' · '),
    menu,
    actions: card.isOwner && (
      <div className="ts-slot-actions">
        <BotonIcono label={`Cambiar título de ${title}`} onClick={rename}><Pencil /></BotonIcono>
        <BotonIcono label={`Borrar partida ${title}`} onClick={borrar} disabled={busy}><Trash2 /></BotonIcono>
      </div>
    ),
  };
}

export type MesaInicio = ReturnType<typeof mesaDe>;

function FilaMesas({ mesas, userId, canCreate }: { mesas: MesaInicio[]; userId: string; canCreate: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const [antes, setAntes] = useState(false);
  const [despues, setDespues] = useState(false);

  useEffect(() => {
    const fila = panel.current?.querySelector('ul');
    if (!fila) return;
    const medir = () => {
      setAntes(fila.scrollLeft > 1);
      setDespues(fila.scrollLeft + fila.clientWidth < fila.scrollWidth - 1);
    };
    const cambios = new ResizeObserver(medir);
    cambios.observe(fila);
    fila.addEventListener('scroll', medir);
    return () => {
      cambios.disconnect();
      fila.removeEventListener('scroll', medir);
    };
  }, [mesas.length, canCreate]);

  function desplazar(sentido: number) {
    const fila = panel.current?.querySelector('ul');
    if (!fila || fila.children.length < 2) return;
    // En el extremo final puede quedar media tarjeta a la izquierda. Al
    // volver, esa tarjeta también tiene que verse completa.
    const paso = fila.children[1].getBoundingClientRect().left - fila.children[0].getBoundingClientRect().left;
    if (paso <= 0) return;
    const visibles = Math.max(1, Math.floor(fila.clientWidth / paso));
    const redondear = sentido > 0 ? Math.floor : Math.ceil;
    const actual = redondear((fila.scrollLeft + sentido) / paso);
    fila.scrollTo({ left: (actual + sentido * visibles) * paso });
  }

  return (
    <div className="inicio__mesas" ref={panel}>
      {(antes || despues) && (
        <div className="inicio__flechas">
          <BotonIcono label="Mesas anteriores" disabled={!antes} onClick={() => desplazar(-1)}><ChevronLeft /></BotonIcono>
          <BotonIcono label="Mesas siguientes" disabled={!despues} onClick={() => desplazar(1)}><ChevronRight /></BotonIcono>
        </div>
      )}
      <YourTables campaigns={mesas} userId={userId} onNewCampaign={canCreate ? () => go('/nueva') : undefined} />
    </div>
  );
}

export function MesasInicio(props: Props) {
  const mesas = props.cards.map((card) => mesaDe(card, props));
  // Abrir otra sala no debe desplazar la última aventura que sí se jugó.
  const ultima = pickContinue(mesas.filter((m) => m.status === 'active')) ?? pickContinue(mesas);
  if (!ultima) return null;
  const ordenadas = [ultima, ...mesas.filter((m) => m !== ultima)];
  return (
    <>
      <section className="inicio__destacada" aria-label={ultima.title}>
        <ScreenBackdrop campaign={ultima} />
        <ContinueHero campaign={ultima} userId={props.userId} />
        <RecapPanel campaign={ultima} />
        <ThemeOrnaments surface="lobby" />
      </section>
      <FilaMesas mesas={ordenadas} userId={props.userId} canCreate={props.canCreate} />
    </>
  );
}
