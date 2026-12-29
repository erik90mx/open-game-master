// Mezcla pura de LiveEvent sobre el estado de la mesa. No toca red ni DOM.
import type { CampaignView, CharacterView, LiveEvent, Message } from '../../shared/types.ts';
import type { ApiError } from '../api.ts';

export interface TableState {
  view: CampaignView | null;
  messages: Message[];
  hasMore: boolean;
  live: { id: string; text: string } | null;
  connected: boolean;
  error: ApiError | null;
  /** Cuenta de avisos `side`: algo cambió en notas o chat entre jugadores. */
  side: number;
}

export function estadoInicialTabla(): TableState {
  return {
    view: null,
    messages: [],
    hasMore: false,
    live: null,
    connected: false,
    error: null,
    side: 0,
  };
}

/** Ordena por seq y quita repetidos por id o por número de secuencia. */
export function normalizarMensajes(lista: readonly Message[]): Message[] {
  const porId = new Map<string, Message>();
  for (const mensaje of lista) porId.set(mensaje.id, mensaje);
  const porSeq = new Map<number, Message>();
  for (const mensaje of porId.values()) {
    const previo = porSeq.get(mensaje.seq);
    if (!previo) porSeq.set(mensaje.seq, mensaje);
  }
  return [...porSeq.values()].sort((a, b) => a.seq - b.seq);
}

/** Une mensajes viejos (página anterior) con los actuales; los actuales ganan si hay choque. */
export function unirMensajes(actuales: readonly Message[], anteriores: readonly Message[]): Message[] {
  const porId = new Map<string, Message>();
  for (const mensaje of anteriores) porId.set(mensaje.id, mensaje);
  for (const mensaje of actuales) porId.set(mensaje.id, mensaje);
  const porSeq = new Map<number, Message>();
  for (const mensaje of porId.values()) {
    const previo = porSeq.get(mensaje.seq);
    if (!previo) {
      porSeq.set(mensaje.seq, mensaje);
      continue;
    }
    const actualGana = actuales.some((entrada) => entrada.id === mensaje.id);
    const previoGana = actuales.some((entrada) => entrada.id === previo.id);
    if (actualGana || !previoGana) porSeq.set(mensaje.seq, mensaje);
  }
  return [...porSeq.values()].sort((a, b) => a.seq - b.seq);
}

function conMensaje(estado: TableState, mensaje: Message): TableState {
  const messages = normalizarMensajes([...estado.messages, mensaje]);
  return {
    ...estado,
    messages,
    live: mensaje.kind === 'gm' ? null : estado.live,
    connected: true,
    error: null,
  };
}

function fusionarPersonajes(base: CharacterView[], cambios: CharacterView[]): CharacterView[] {
  if (cambios.length === 0) return base;
  const lista = [...base];
  for (const cambio of cambios) {
    const indice = lista.findIndex((entrada) => entrada.character.id === cambio.character.id);
    if (indice >= 0) lista[indice] = cambio;
    else lista.push(cambio);
  }
  return lista;
}

function aplicarPatch(
  estado: TableState,
  evento: Extract<LiveEvent, { type: 'patch' }>,
): TableState {
  if (!estado.view) return { ...estado, connected: true, error: null };
  const set = evento.set;
  const view = { ...estado.view, ...set } as CampaignView;
  if (evento.characters && evento.characters.length > 0) {
    view.characters = fusionarPersonajes(view.characters, evento.characters);
  } else if (set.characters) {
    view.characters = set.characters;
  }
  return { ...estado, view, connected: true, error: null };
}

export function mergeLiveEvent(estado: TableState, evento: LiveEvent): TableState {
  // Compatibilidad mínima con emisores antiguos que todavía mandaban la vista completa.
  if ((evento as { type?: string }).type === 'view') {
    const view = (evento as unknown as { view: CampaignView }).view;
    return { ...estado, view, connected: true, error: null };
  }
  switch (evento.type) {
    case 'hello':
      return {
        view: evento.view,
        messages: normalizarMensajes(evento.messages),
        hasMore: evento.hasMore,
        live: null,
        connected: true,
        error: null,
        side: estado.side,
      };
    case 'side':
      return { ...estado, side: estado.side + 1 };
    case 'patch':
      return aplicarPatch(estado, evento);
    case 'message':
      return conMensaje(estado, evento.message);
    case 'delta': {
      if (evento.reset) {
        return { ...estado, live: null, connected: true, error: null };
      }
      const mismo = estado.live && estado.live.id === evento.id;
      const texto = mismo ? `${estado.live?.text ?? ''}${evento.text}` : evento.text;
      return {
        ...estado,
        live: { id: evento.id, text: texto },
        connected: true,
        error: null,
      };
    }
    case 'deltaEnd':
      // No se borra `live` aquí: evita el parpadeo hasta que llegue el mensaje gm.
      return { ...estado, connected: true, error: null };
    case 'reset':
      return {
        view: evento.view,
        messages: normalizarMensajes(evento.messages),
        hasMore: evento.hasMore,
        live: null,
        connected: true,
        error: null,
        side: estado.side,
      };
    case 'ping':
      return estado.connected && estado.error === null ? estado : { ...estado, connected: true };
    default:
      return estado;
  }
}
