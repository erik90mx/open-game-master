// Contexto de una mesa: estado en vivo, sesión, contenido y acciones de juego.
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { CampaignView, CharacterView, DeathMove, Pending, RestMove, Square, User } from '../../shared/types.ts';
import type { CharacterPatchInput, RollInput } from '../../shared/api.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { avisar } from '../kit/Avisos.tsx';
import {
  ApiError,
  adjust as apiAdjust,
  attack as apiAttack,
  death as apiDeath,
  defend as apiDefend,
  editCharacter as apiEditCharacter,
  help as apiHelp,
  level as apiLevel,
  rest as apiRest,
  restFinish as apiRestFinish,
  restMoves as apiRestMoves,
  resume as apiResume,
  retry as apiRetry,
  roll as apiRoll,
  say as apiSay,
  undo as apiUndo,
  walk as apiWalk,
  unroll as apiUnroll,
  useAction as apiUse,
} from '../api.ts';
import { useNarrationAudio } from '@/app/campaigns/[campaignId]/useNarrationAudio';
import { noteTableLanguage } from '@/lib/dictation-language';
import { languageFromLocale } from '@/lib/language/server-language';
import type { NarrationAudio } from '@/app/campaigns/[campaignId]/useNarrationAudio';
import { useContent } from './content.ts';
import { useMe } from './me.ts';
import { useSlice } from './table.ts';
import type { TableStore } from './table.ts';
import { createTable } from './table.ts';

export interface Pick {
  title: string;
  valid: string[];
  max: number;
  chosen: string[];
  confirm: string;
  done(ids: string[]): void;
}

export interface MesaAct {
  say: (text: string, aside?: boolean, square?: Square | null) => Promise<boolean>;
  attack: (weaponId: string | null, targets: string[]) => Promise<boolean>;
  walk: (square: Square) => Promise<boolean>;
  use: (sourceId: string, actionId: string, targets?: string[], scale?: number) => Promise<boolean>;
  roll: (input?: Partial<RollInput>) => Promise<boolean>;
  help: () => Promise<boolean>;
  unroll: () => Promise<boolean>;
  /** `characterId`: responder por otro; solo quien creó la partida. En `roll` va dentro de `input`. */
  defend: (options: Record<string, number>, characterId?: string) => Promise<boolean>;
  rest: (rest: 'short' | 'long') => Promise<boolean>;
  restMoves: (moves: RestMove[], characterId?: string) => Promise<boolean>;
  restFinish: () => Promise<boolean>;
  death: (move: DeathMove, words?: string, characterId?: string) => Promise<boolean>;
  undo: () => Promise<boolean>;
  retry: () => Promise<boolean>;
  resume: () => Promise<boolean>;
  level: () => Promise<boolean>;
  adjust: (characterId: string, res: 'hp' | 'stress' | 'armor' | 'hope', delta: number) => Promise<boolean>;
  editCharacter: (characterId: string, patch: CharacterPatchInput) => Promise<boolean>;
}

export interface Mesa {
  store: TableStore;
  id: string;
  me: User | null;
  ix: ContentIndex | null;
  view: CampaignView | null;
  mine: CharacterView | null;
  isOwner: boolean;
  narrating: boolean;
  pending: Pending | null;
  pendingIsMine: boolean;
  act: MesaAct;
  sending: boolean;
  pick: Pick | null;
  setPick: (pick: Pick | null) => void;
  voz: NarrationAudio;
}

const MesaContext = createContext<Mesa | null>(null);

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo completar la acción.';
}

function esMia(pending: Pending | null, mine: CharacterView | null): boolean {
  if (!pending || !mine) return false;
  if (pending.type === 'rest') return pending.choices[mine.character.id] == null;
  return pending.characterId === mine.character.id;
}

export interface MesaProviderProps {
  id: string;
  children: ReactNode;
}

export function MesaProvider({ id, children }: MesaProviderProps) {
  const [store] = useState<TableStore>(() => createTable(id));
  useEffect(() => {
    store.open();
    return () => {
      store.close();
    };
  }, [store]);
  const meCargado = useMe();
  const me = meCargado ?? null;
  const ix = useContent();
  const view = useSlice(store, (estado) => estado.view);
  const hayVista = Boolean(view);
  const idiomaMesa = view?.language ?? 'es';
  useEffect(() => {
    if (!hayVista) return;
    const tableLanguage = languageFromLocale(idiomaMesa);
    if (tableLanguage) noteTableLanguage(id, tableLanguage);
  }, [id, hayVista, idiomaMesa]);
  const [sending, setSending] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const voz = useNarrationAudio();

  const mine: CharacterView | null =
    view && me
      ? view.characters.find((entrada) => entrada.character.userId === me.id) ?? null
      : null;

  const ejercer = async (operacion: () => Promise<unknown>): Promise<boolean> => {
    setSending(true);
    try {
      await operacion();
      return true;
    } catch (error) {
      avisar(mensajeDeError(error), { tono: 'error' });
      return false;
    } finally {
      setSending(false);
    }
  };

  const act: MesaAct = {
    say: (text, aside = false, square = null) =>
      ejercer(() => apiSay(id, { text, aside, ...(square ? { square } : {}) })),
    attack: (weaponId, targets) => ejercer(() => apiAttack(id, { weaponId, targets })),
    walk: (square) => ejercer(() => apiWalk(id, square)),
    use: (sourceId, actionId, targets = [], scale = 1) =>
      ejercer(() => apiUse(id, { sourceId, actionId, targets, scale })),
    roll: (input = {}) => ejercer(() => apiRoll(id, input)),
    help: () => ejercer(() => apiHelp(id)),
    unroll: () => ejercer(() => apiUnroll(id)),
    defend: (options, characterId) => ejercer(() => apiDefend(id, { options, characterId })),
    rest: (restValue) => ejercer(() => apiRest(id, { rest: restValue })),
    restMoves: (moves, characterId) => ejercer(() => apiRestMoves(id, { moves, characterId })),
    restFinish: () => ejercer(() => apiRestFinish(id)),
    death: (move, words, characterId) => ejercer(() => apiDeath(id, { move, words, characterId })),
    undo: () => {
      voz.stop();
      return ejercer(() => apiUndo(id));
    },
    retry: () => ejercer(() => apiRetry(id)),
    resume: () => ejercer(() => apiResume(id)),
    level: () => ejercer(() => apiLevel(id)),
    adjust: (characterId, res, delta) => ejercer(() => apiAdjust(id, { characterId, res, delta })),
    editCharacter: (characterId, patch) => ejercer(() => apiEditCharacter(characterId, patch)),
  };

  const pending = view?.turn.pending ?? null;
  const valor: Mesa = {
    store,
    id,
    me,
    ix,
    view,
    mine,
    isOwner: Boolean(view && me && view.ownerId === me.id),
    narrating: view?.turn.status === 'thinking' || view?.turn.status === 'writing',
    pending,
    pendingIsMine: esMia(pending, mine),
    act,
    sending,
    pick,
    setPick,
    voz,
  };

  return <MesaContext.Provider value={valor}>{children}</MesaContext.Provider>;
}

export function useMesa(): Mesa {
  const valor = useContext(MesaContext);
  if (!valor) throw new Error('useMesa debe usarse dentro de MesaProvider.');
  return valor;
}
