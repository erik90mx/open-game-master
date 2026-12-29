import { describe, expect, test } from 'vitest';
import type { CampaignView, CharacterView, LiveEvent, Message, User } from '../src/shared/types.ts';
import { mergeLiveEvent, estadoInicialTabla, normalizarMensajes } from '../src/web/store/merge.ts';

function mensaje(seq: number, kind: Message['kind'], text = `mensaje ${seq}`, id = `m${seq}`): Message {
  return {
    id,
    seq,
    kind,
    userId: kind === 'player' ? 'ana' : null,
    characterId: null,
    text,
    data: null,
    at: '2026-01-01T00:00:00.000Z',
  };
}

function vista(id: string, title: string): CampaignView {
  return {
    id,
    title,
    status: 'playing',
    cover: '',
    frame: 'libre',
    premise: '',
    avoid: '',
    ownerId: 'ana',
    code: 'ABCDEF',
    members: [],
    fear: 1,
    session: { number: 1, lastActivityAt: '' },
    chapter: { number: 1, title: '' },
    scene: {
      id: 'scene',
      title: 'La costa',
      place: 'El faro',
      text: '',
      kind: 'exploration',
      image: null,
      adversaries: [],
      startedAt: '',
    },
    turn: {
      spotlight: 'players',
      status: 'idle',
      pending: null,
      queue: [],
      freeMoves: 0,
      activated: [],
      suggestions: [],
      error: null,
    },
    characters: [],
    journal: [],
    countdowns: [],
    shortRests: 0,
    version: 1,
    createdAt: '',
    updatedAt: '',
  } as CampaignView;
}

function personaje(id: string, nombre: string): CharacterView {
  return {
    character: { id, name: nombre } as CharacterView['character'],
    sheet: {} as CharacterView['sheet'],
  };
}

describe('mezcla pura de LiveEvent', () => {
  test('hello carga todo y delta/deltaEnd conservan el texto en vivo sin parpadear', () => {
    let estado = estadoInicialTabla();
    const base = vista('mesa', 'La costa hundida');
    estado = mergeLiveEvent(estado, {
      type: 'hello',
      view: base,
      messages: [mensaje(1, 'player')],
      hasMore: true,
    });
    expect(estado.view?.title).toBe('La costa hundida');
    expect(estado.connected).toBe(true);
    expect(estado.hasMore).toBe(true);

    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-1', text: 'El faro ' });
    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-1', text: 'gime.' });
    expect(estado.live).toEqual({ id: 'dj-1', text: 'El faro gime.' });

    estado = mergeLiveEvent(estado, { type: 'deltaEnd', id: 'dj-1' });
    expect(estado.live).toEqual({ id: 'dj-1', text: 'El faro gime.' });

    // Un trozo desordenado que llega después de deltaEnd se sigue sumando.
    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-1', text: ' Sube la marea.' });
    expect(estado.live?.text).toBe('El faro gime. Sube la marea.');

    // El siguiente mensaje gm sí limpia el texto en vivo.
    estado = mergeLiveEvent(estado, {
      type: 'message',
      message: mensaje(2, 'gm', 'El faro gime. Sube la marea.'),
    });
    expect(estado.live).toBeNull();
    expect(estado.messages.map((m) => m.seq)).toEqual([1, 2]);
  });

  test('delta con reset limpia live y los mensajes repetidos o fuera de orden se ordenan', () => {
    let estado = estadoInicialTabla();
    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-2', text: 'Borrador' });
    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-2', text: '', reset: true });
    expect(estado.live).toBeNull();

    estado = mergeLiveEvent(estado, { type: 'message', message: mensaje(3, 'player') });
    estado = mergeLiveEvent(estado, { type: 'message', message: mensaje(1, 'player') });
    estado = mergeLiveEvent(estado, { type: 'message', message: mensaje(2, 'gm') });
    estado = mergeLiveEvent(estado, { type: 'message', message: mensaje(2, 'gm') });
    estado = mergeLiveEvent(estado, { type: 'message', message: mensaje(2, 'gm', 'repetido', 'm2') });
    expect(estado.messages.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(estado.messages).toHaveLength(3);
    expect(normalizarMensajes([...estado.messages, mensaje(2, 'gm')])).toHaveLength(3);
  });

  test('patch fusiona cambios y personajes; reset reemplaza sin dejar rastros', () => {
    let estado = estadoInicialTabla();
    const base = vista('mesa', 'La costa hundida');
    base.characters = [personaje('k1', 'Kael')];
    estado = mergeLiveEvent(estado, {
      type: 'hello',
      view: base,
      messages: [mensaje(1, 'player')],
      hasMore: true,
    });
    estado = mergeLiveEvent(estado, { type: 'delta', id: 'dj-3', text: 'Narrando' });
    estado = mergeLiveEvent(estado, {
      type: 'patch',
      set: {
        title: 'El faro roto',
        fear: 4,
        turn: { ...base.turn, status: 'writing' },
      },
      characters: [personaje('k1', 'Kael actualizado'), personaje('k2', 'Bria')],
    });
    expect(estado.view?.title).toBe('El faro roto');
    expect(estado.view?.fear).toBe(4);
    expect(estado.view?.turn.status).toBe('writing');
    expect(estado.view?.characters.map((c) => c.character.name)).toEqual(['Kael actualizado', 'Bria']);
    expect(estado.live?.text).toBe('Narrando');
    expect(estado.messages).toHaveLength(1);

    estado = mergeLiveEvent(estado, {
      type: 'reset',
      view: vista('mesa', 'Otra vez'),
      messages: [mensaje(5, 'gm', 'Reinicio')],
      hasMore: false,
    });
    expect(estado.view?.title).toBe('Otra vez');
    expect(estado.view?.characters).toEqual([]);
    expect(estado.messages.map((m) => m.seq)).toEqual([5]);
    expect(estado.hasMore).toBe(false);
    expect(estado.live).toBeNull();

    const mismo = mergeLiveEvent(estado, { type: 'ping' });
    expect(mismo).toBe(estado);
  });

  test('el aviso antiguo de vista completa y un error de red se recuperan con hello', () => {
    let estado = estadoInicialTabla();
    estado = { ...estado, connected: false, error: { status: 0, message: 'Sin conexión' } as never };
    estado = mergeLiveEvent(estado, {
      type: 'hello',
      view: vista('mesa', 'De vuelta'),
      messages: [],
      hasMore: false,
    });
    expect(estado.connected).toBe(true);
    expect(estado.error).toBeNull();

    const antiguo = { type: 'view', view: vista('mesa', 'Vieja vista') } as unknown as LiveEvent;
    estado = mergeLiveEvent(estado, antiguo);
    expect(estado.view?.title).toBe('Vieja vista');
  });
});

// Evita que el import de User quede sin uso en algunos linters.
export type _Usuario = User;
