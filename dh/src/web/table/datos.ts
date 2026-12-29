// Contenedores de datos de los paneles del motor: piden notas, hechos, capítulos y chat lateral.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Member } from '../../shared/types.ts';
import { RUTA_MOTOR } from '../../shared/ruta.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { etiquetaDe } from '../../idiomas/idioma.ts';
export interface NotaMotor {
  characterId: string | null;
  status: string;
}

export interface LugarMotor {
  id: string;
  name: string;
  parentName: string | null;
  visited: boolean;
  isCurrent: boolean;
}

export type HechoMotor = Record<string, unknown>;
export type CapituloMotor = Record<string, unknown>;

export interface HiloLateral {
  unread: number;
}

export type MiembroMotor = Record<string, unknown>;

export function miembrosMotor(members: readonly Member[], ownerId: string): MiembroMotor[] {
  return members.map((member) => ({
    userId: member.userId,
    username: member.name,
    avatar: member.avatar ? { url: member.avatar } : null,
    role: member.userId === ownerId ? 'owner' : 'player',
    ready: true,
    useRealDice: false,
    holdRolls: false,
    muted: false,
    activeCharacterId: member.characterId ?? '',
    partyOrder: [],
    joinedAt: member.lastSeenAt,
  })) as MiembroMotor[];
}

export function notasPendientes(notes: readonly NotaMotor[]): NotaMotor[] {
  return notes.filter((note) => note.characterId === null && note.status === 'pending');
}

export function noLeidos(threads: readonly HiloLateral[]): number {
  return threads.reduce((total, thread) => total + (Number.isFinite(thread.unread) ? Math.max(0, thread.unread) : 0), 0);
}

function grupoLugar(lugar: LugarMotor): number {
  if (lugar.isCurrent) return 0;
  return lugar.visited ? 1 : 2;
}

/** El actual, los visitados y luego los que solo se conocen; dentro de cada grupo, por nombre en español. */
export function ordenarLugares(lugares: readonly LugarMotor[]): LugarMotor[] {
  return [...lugares].sort((uno, otro) => {
    const grupo = grupoLugar(uno) - grupoLugar(otro);
    if (grupo !== 0) return grupo;
    return uno.name.localeCompare(otro.name, etiquetaDe(IDIOMA));
  });
}

export function fraseLugar(lugar: Pick<LugarMotor, 'isCurrent' | 'visited' | 'parentName'>): string {
  const base = lugar.isCurrent ? 'Aquí están' : lugar.visited ? 'Ya estuvieron aquí' : 'Sin visitar';
  return lugar.parentName ? `${base}, en ${lugar.parentName}` : base;
}

function urlCampana(campaignId: string, resto: string): string {
  return `${RUTA_MOTOR}/campaigns/${encodeURIComponent(campaignId)}/${resto}`;
}

async function pedirLista<T>(url: string, clave: string, mensaje: string): Promise<T[]> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(mensaje);
  const data = (await response.json()) as Record<string, unknown> | null;
  const lista = data?.[clave];
  if (!Array.isArray(lista)) throw new Error(mensaje);
  return lista as T[];
}

export interface DatosRemotos<T> {
  datos: T;
  cargando: boolean;
  error: string | null;
  recargar: () => Promise<void>;
}

function useListaRemota<T>(
  campaignId: string,
  resto: string,
  claveRespuesta: string,
  mensaje: string,
  side: number,
  clave: string,
): DatosRemotos<T[]> {
  const [datos, setDatos] = useState<T[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const ultima = useRef(0);

  const recargar = useCallback(async () => {
    const turno = ++ultima.current;
    try {
      const lista = await pedirLista<T>(urlCampana(campaignId, resto), claveRespuesta, mensaje);
      if (turno !== ultima.current) return;
      setDatos(lista);
      setError(null);
    } catch {
      if (turno !== ultima.current) return;
      setError(mensaje);
    } finally {
      if (turno === ultima.current) setCargando(false);
    }
  }, [campaignId, resto, claveRespuesta, mensaje]);

  useEffect(() => {
    // La petición trae los datos y actualiza el estado cuando responde.
    // oxlint-disable-next-line react/set-state-in-effect
    void recargar();
  }, [recargar, side, clave]);

  return { datos, cargando, error, recargar };
}

export function useNotas(campaignId: string, side: number, clave: string): DatosRemotos<NotaMotor[]> {
  return useListaRemota<NotaMotor>(campaignId, 'notes', 'notes', 'No se pudieron cargar las notas.', side, clave);
}

export function useHechos(campaignId: string, side: number, clave: string): DatosRemotos<HechoMotor[]> {
  return useListaRemota<HechoMotor>(campaignId, 'facts', 'facts', 'No se pudieron cargar los hechos.', side, clave);
}

export function useCapitulos(campaignId: string, side: number, clave: string): DatosRemotos<CapituloMotor[]> {
  return useListaRemota<CapituloMotor>(campaignId, 'chapters', 'chapters', 'No se pudieron cargar los capítulos.', side, clave);
}

export function useLugares(campaignId: string, side: number, clave: string): DatosRemotos<LugarMotor[]> {
  return useListaRemota<LugarMotor>(campaignId, 'overworld', 'locations', 'No se pudieron cargar los lugares.', side, clave);
}

export function useSideChat(campaignId: string, side: number, clave: string): DatosRemotos<HiloLateral[]> {
  return useListaRemota<HiloLateral>(campaignId, 'side-chat', 'threads', 'No se pudo cargar el chat.', side, clave);
}
