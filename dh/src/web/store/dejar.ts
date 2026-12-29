import { appConfirm } from '@/components/ui/ConfirmDialog';
import type { CampaignCard } from '../../shared/types.ts';
import {
  deleteCampaign,
  finishCampaign,
  removeMember,
  unseatCharacter,
} from '../api.ts';
import { avisar } from '../kit/Avisos.tsx';
import { go } from '../router.ts';

interface Confirmacion {
  titulo: string;
  cuerpo: string;
  accion: string;
  aviso?: string;
  error: string;
  alConfirmar?: () => void;
  ejecutar: () => Promise<unknown>;
}

function mensajeDeError(error: unknown, porDefecto: string): string {
  return error instanceof Error && error.message ? error.message : porDefecto;
}

async function confirmarYHacer({
  titulo,
  cuerpo,
  accion,
  aviso,
  error,
  alConfirmar,
  ejecutar,
}: Confirmacion): Promise<boolean> {
  const confirmado = await appConfirm(cuerpo, {
    title: titulo,
    actionLabel: accion,
    tone: 'danger',
  });
  if (!confirmado) return false;
  alConfirmar?.();
  try {
    await ejecutar();
    if (aviso) avisar(aviso, { tono: 'exito' });
    return true;
  } catch (fallo) {
    avisar(mensajeDeError(fallo, error), { tono: 'error' });
    return false;
  }
}

export async function dejarPartida(
  idMesa: string,
  idUsuario: string,
  alConfirmar?: () => void,
): Promise<boolean> {
  return confirmarYHacer({
    titulo: '¿Dejar la partida?',
    cuerpo: 'Tu personaje queda libre en tu lista.',
    accion: 'Dejar la partida',
    error: 'No se pudo dejar la partida.',
    alConfirmar,
    ejecutar: async () => {
      await removeMember(idMesa, idUsuario);
      go('/');
    },
  });
}

export async function borrarPartida(
  partida: Pick<CampaignCard, 'id' | 'title' | 'status'>,
  alConfirmar?: () => void,
): Promise<boolean> {
  const titulo = partida.title.trim() || 'Partida sin título';
  const cuerpo =
    `«${titulo}» se borra para todo el grupo, con su historia y sus mensajes. No se puede deshacer.` +
    (partida.status !== 'finished' ? ' Los personajes quedan libres.' : '');
  return confirmarYHacer({
    titulo: '¿Borrar la partida?',
    cuerpo,
    accion: 'Borrar partida',
    aviso: 'Partida borrada.',
    error: 'No se pudo borrar la partida.',
    alConfirmar,
    ejecutar: () => deleteCampaign(partida.id),
  });
}

export async function terminarPartida(
  id: string,
  alConfirmar?: () => void,
): Promise<boolean> {
  return confirmarYHacer({
    titulo: '¿Terminar la partida?',
    cuerpo:
      'Ya nadie podrá jugarla, pero la historia se queda aquí para leerla. Los personajes quedan libres con su nivel, su oro y su equipo. No se puede deshacer.',
    accion: 'Terminar partida',
    aviso: 'La partida terminó.',
    error: 'No se pudo terminar la partida.',
    alConfirmar,
    ejecutar: () => finishCampaign(id),
  });
}

export async function sacarPersonaje(
  id: string,
  nombre: string,
  alConfirmar?: () => void,
): Promise<boolean> {
  return confirmarYHacer({
    titulo: `¿Sacar a ${nombre} de la partida?`,
    cuerpo: `Queda libre en tu lista, con su nivel y su equipo. La partida sigue guardada: puedes volver con ${nombre} o con otro personaje.`,
    accion: 'Sacar',
    aviso: `${nombre} ya está libre.`,
    error: `No se pudo sacar a ${nombre} de la partida.`,
    alConfirmar,
    ejecutar: () => unseatCharacter(id),
  });
}
