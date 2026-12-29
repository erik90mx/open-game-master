// Cliente HTTP de la mesa: una función tipada por ruta y un solo manejo de errores.
import type {
  CampaignCard,
  CampaignView,
  CharacterView,
  ContentPack,
  Me,
  Message,
} from '../shared/types.ts';
import type {
  AdjustInput,
  AttackInput,
  CampaignCreateInput,
  CampaignPatchInput,
  CharacterDraftInput,
  CharacterPatchInput,
  DeathInput,
  DefendInput,
  JoinInput,
  LevelRecordInput,
  RestInput,
  RestMovesInput,
  RollInput,
  SayInput,
  SeatInput,
  SuggestInput,
  UseInput,
  WalkInput,
} from '../shared/api.ts';
import { RUTA_BASE } from '../shared/ruta.ts';
import { IDIOMA } from '../idiomas/cliente.ts';
import { odmLocaleHeaders } from '../puertos/idioma.ts';
import { cierraSesionLocal } from './store/me.ts';

export const API_BASE = `${RUTA_BASE}/api`;
export const SIN_CONEXION = 'Sin conexión con la mesa. Revisa tu red e inténtalo de nuevo.';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface RespuestaMensajes {
  messages: Message[];
  hasMore: boolean;
}

export interface RespuestaJuego {
  ok?: boolean;
  accepted?: boolean;
  guide?: string;
  lines?: string[];
  error?: string;
  [clave: string]: unknown;
}

export interface RespuestaUndo extends RespuestaJuego {
  ok: boolean;
  view?: CampaignView;
  messages?: Message[];
  hasMore?: boolean;
}

export interface MarcoCampana {
  id: string;
  name: string;
  nameEn?: string;
  text: string;
  cover: string;
  official?: boolean;
  guide: string;
}

export type ContenidoJugador = Omit<ContentPack, 'adversaries' | 'environments'> & {
  retratos?: Record<string, string[]>;
};

export interface RetratoPropio {
  id: string;
  url: string;
  at: string;
}

export interface RespuestaRetratos {
  portraits: RetratoPropio[];
}

export interface RespuestaBorradoRetrato {
  ok: boolean;
  cleared: string[];
}

export async function pedir<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const headers = new Headers(opciones.headers);
  for (const [clave, valor] of Object.entries(odmLocaleHeaders())) headers.set(clave, valor);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  let cuerpo: BodyInit | undefined;
  if (opciones.body !== undefined) {
    if (opciones.body instanceof Blob) {
      if (!headers.has('content-type') && opciones.body.type) {
        headers.set('content-type', opciones.body.type);
      }
      cuerpo = opciones.body;
    } else {
      headers.set('content-type', 'application/json');
      cuerpo = typeof opciones.body === 'string' ? opciones.body : JSON.stringify(opciones.body);
    }
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${API_BASE}${ruta}`, {
      credentials: 'same-origin',
      ...opciones,
      headers,
      ...(cuerpo !== undefined ? { body: cuerpo } : {}),
    });
  } catch {
    throw new ApiError(0, SIN_CONEXION);
  }

  let datos: unknown = null;
  const texto = await respuesta.text();
  if (texto) {
    try {
      datos = JSON.parse(texto) as unknown;
    } catch {
      datos = null;
    }
  }

  if (respuesta.status === 401) {
    cierraSesionLocal();
    const mensaje =
      datos && typeof datos === 'object' && 'error' in datos && typeof datos.error === 'string'
        ? datos.error
        : 'Necesitas iniciar sesión.';
    throw new ApiError(401, mensaje);
  }

  if (!respuesta.ok) {
    const mensaje =
      datos && typeof datos === 'object' && 'error' in datos && typeof datos.error === 'string'
        ? datos.error
        : `No se pudo completar la petición (${respuesta.status}).`;
    throw new ApiError(respuesta.status, mensaje);
  }

  return datos as T;
}

function conCuerpo(metodo: 'POST' | 'PATCH' | 'DELETE', body?: unknown): RequestInit {
  return {
    method: metodo,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
}

export function urlEventos(id: string): string {
  return `${API_BASE}/campaigns/${encodeURIComponent(id)}/events`;
}

export function urlVoz(id: string, messageId: string): string {
  return `${API_BASE}/campaigns/${encodeURIComponent(id)}/voice/${encodeURIComponent(messageId)}`;
}

export const getHealth = (): Promise<{ ok: boolean; version: string }> => pedir('/health');

/** `fresco`: sin la copia de la sesión que el servidor guarda unos segundos. */
export const getMe = (fresco = false): Promise<Me> => pedir(fresco ? '/me?fresco=1' : '/me');

export const getContent = (): Promise<ContenidoJugador> =>
  pedir(`/content?idioma=${encodeURIComponent(IDIOMA)}`);

export const getFrames = (): Promise<MarcoCampana[]> =>
  pedir(`/frames?idioma=${encodeURIComponent(IDIOMA)}`);

export const getCampaigns = (): Promise<CampaignCard[]> => pedir('/campaigns');

export const createCampaign = (body: CampaignCreateInput): Promise<CampaignView> =>
  pedir('/campaigns', conCuerpo('POST', body));

export const getCampaign = (id: string): Promise<CampaignView> =>
  pedir(`/campaigns/${encodeURIComponent(id)}`);

export const patchCampaign = (id: string, body: CampaignPatchInput): Promise<CampaignView> =>
  pedir(`/campaigns/${encodeURIComponent(id)}`, conCuerpo('PATCH', body));

export const deleteCampaign = (id: string): Promise<{ ok: boolean }> =>
  pedir(`/campaigns/${encodeURIComponent(id)}`, conCuerpo('DELETE'));

export const join = (code: string | JoinInput): Promise<CampaignView> => {
  const body: JoinInput = typeof code === 'string' ? { code } : code;
  return pedir('/join', conCuerpo('POST', body));
};

export const joinCampaign = join;

export const seatCharacter = (id: string, characterIdOrBody: string | SeatInput): Promise<CampaignView> => {
  const body: SeatInput = typeof characterIdOrBody === 'string' ? { characterId: characterIdOrBody } : characterIdOrBody;
  return pedir(`/campaigns/${encodeURIComponent(id)}/seat`, conCuerpo('POST', body));
};

/** Suelta al personaje propio sin salir de la mesa. */
export const unseatCharacter = (id: string): Promise<CampaignView> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/seat`, conCuerpo('DELETE'));

export const finishCampaign = (id: string): Promise<CampaignView> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/finish`, conCuerpo('POST'));

export const startCampaign = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/start`, conCuerpo('POST'));

export const removeMember = (id: string, userId: string): Promise<{ ok: boolean }> =>
  pedir(
    `/campaigns/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
    conCuerpo('DELETE'),
  );

export const leaveCampaign = removeMember;

export const getMessages = (id: string, before?: number | null): Promise<RespuestaMensajes> => {
  const consulta = before !== null && before !== undefined ? `?before=${encodeURIComponent(String(before))}` : '';
  return pedir(`/campaigns/${encodeURIComponent(id)}/messages${consulta}`);
};

export const say = (id: string, cuerpo: SayInput | string, aside = false): Promise<RespuestaJuego> => {
  const body: SayInput = typeof cuerpo === 'string' ? { text: cuerpo, aside } : cuerpo;
  return pedir(`/campaigns/${encodeURIComponent(id)}/say`, conCuerpo('POST', body));
};

export const attack = (id: string, body: AttackInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/attack`, conCuerpo('POST', body));

export const walk = (id: string, body: WalkInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/walk`, conCuerpo('POST', body));

export const useAction = (id: string, body: UseInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/use`, conCuerpo('POST', body));

export const usar = useAction;

export const roll = (id: string, body: Partial<RollInput> = {}): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/roll`, conCuerpo('POST', body));

export const help = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/help`, conCuerpo('POST'));

export const unroll = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/unroll`, conCuerpo('POST'));

export const defend = (id: string, body: DefendInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/defend`, conCuerpo('POST', body));

export const rest = (id: string, body: RestInput | 'short' | 'long'): Promise<RespuestaJuego> => {
  const datos: RestInput = typeof body === 'string' ? { rest: body } : body;
  return pedir(`/campaigns/${encodeURIComponent(id)}/rest`, conCuerpo('POST', datos));
};

export const restMoves = (id: string, body: RestMovesInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/rest/moves`, conCuerpo('POST', body));

export const restFinish = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/rest/finish`, conCuerpo('POST'));

export const death = (id: string, body: DeathInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/death`, conCuerpo('POST', body));

export const undo = (id: string): Promise<RespuestaUndo> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/undo`, conCuerpo('POST'));

export const retry = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/retry`, conCuerpo('POST'));

export const resume = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/continue`, conCuerpo('POST'));

export const level = (id: string): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/level`, conCuerpo('POST'));

export const adjust = (id: string, body: AdjustInput): Promise<RespuestaJuego> =>
  pedir(`/campaigns/${encodeURIComponent(id)}/adjust`, conCuerpo('POST', body));

export const getCharacters = (): Promise<CharacterView[]> => pedir('/characters');

export const createCharacter = (body: CharacterDraftInput): Promise<CharacterView> =>
  pedir('/characters', conCuerpo('POST', body));

export const patchCharacter = (characterId: string, body: CharacterPatchInput): Promise<CharacterView> =>
  pedir(`/characters/${encodeURIComponent(characterId)}`, conCuerpo('PATCH', body));

export const deleteCharacter = (characterId: string): Promise<{ ok: boolean }> =>
  pedir(`/characters/${encodeURIComponent(characterId)}`, conCuerpo('DELETE'));

export const copyCharacter = (characterId: string): Promise<CharacterView> =>
  pedir(`/characters/${encodeURIComponent(characterId)}/copy`, conCuerpo('POST'));

export const editCharacter = patchCharacter;

export const levelCharacter = (characterId: string, body: LevelRecordInput): Promise<CharacterView> =>
  pedir(`/characters/${encodeURIComponent(characterId)}/level`, conCuerpo('POST', body));

export const suggest = (body: SuggestInput): Promise<Record<string, unknown>> =>
  pedir('/characters/suggest', conCuerpo('POST', body));

export const getPortraits = (): Promise<RespuestaRetratos> => pedir('/portraits');

export const uploadPortrait = (blob: Blob): Promise<RetratoPropio> =>
  pedir('/portraits', { method: 'POST', body: blob });

export const deletePortrait = (id: string): Promise<RespuestaBorradoRetrato> =>
  pedir(`/portraits/${encodeURIComponent(id)}`, conCuerpo('DELETE'));

export const api = {
  getHealth,
  getMe,
  getContent,
  getFrames,
  getCampaigns,
  createCampaign,
  getCampaign,
  patchCampaign,
  deleteCampaign,
  join,
  joinCampaign,
  seatCharacter,
  startCampaign,
  removeMember,
  leaveCampaign,
  getMessages,
  say,
  attack,
  walk,
  use: useAction,
  usar,
  roll,
  help,
  unroll,
  defend,
  rest,
  restMoves,
  restFinish,
  death,
  undo,
  retry,
  resume,
  level,
  adjust,
  getCharacters,
  createCharacter,
  patchCharacter,
  deleteCharacter,
  editCharacter,
  levelCharacter,
  suggest,
  getPortraits,
  uploadPortrait,
  deletePortrait,
  urlEventos,
  urlVoz,
};
