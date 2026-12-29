import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';

interface Compania {
  id: string;
  name: string;
  status: 'alive' | 'down' | 'dead' | 'retired';
}

const estado = vi.hoisted(() => ({
  mineStatus: 'down' as 'alive' | 'down' | 'dead' | 'retired',
  companions: [] as Compania[],
  members: 1,
  narrating: false,
  sending: false,
  suggestions: [] as string[],
  intencion: null as { id: number; square: { x: number; y: number }; texto: string } | null,
  restCalls: [] as string[],
}));

vi.mock('../src/web/store/mesa.tsx', () => ({
  useMesa: () => {
    const character = {
      id: 'kael',
      userId: '42',
      campaignId: 'mesa',
      name: 'Kael',
      status: estado.mineStatus,
      level: 1,
      levelsPending: 0,
      hope: 2,
      marks: { hp: 0, stress: 0, armor: 0 },
      conditions: [],
      toggles: [],
      effects: [],
      used: {},
      tokens: {},
      items: [],
      cards: [],
      experiences: [],
      gold: { handfuls: 0, bags: 0, chests: 0 },
    };
    const sheet = {
      hpMax: 6,
      stressMax: 6,
      hopeMax: 6,
      armorMax: 3,
      tier: 1,
      prof: 1,
      evasion: 12,
      attacks: [],
      features: [],
      restMoves: { short: 2, long: 2, longInShort: 0 },
    };
    const mine = { character, sheet };
    const characters = [
      mine,
      ...estado.companions.map((companion) => ({
        character: {
          ...character,
          id: companion.id,
          userId: `u-${companion.id}`,
          name: companion.name,
          status: companion.status,
        },
        sheet,
      })),
    ];
    const members = Array.from({ length: estado.members }, (_, index) => ({
      userId: index === 0 ? '42' : `u-${estado.companions[index - 1]?.id ?? index}`,
      name: index === 0 ? 'Ana' : estado.companions[index - 1]?.name ?? `Jugador ${index}`,
      avatar: null,
      characterId: index === 0 ? 'kael' : estado.companions[index - 1]?.id ?? `pc${index}`,
      lastSeenAt: '',
    }));
    const view = {
      id: 'mesa',
      title: 'La mesa',
      status: 'playing',
      ownerId: '42',
      version: 1,
      members,
      characters,
      scene: {
        id: 'esc',
        title: 'Escena',
        place: 'Lugar',
        text: '',
        kind: 'exploration',
        image: null,
        adversaries: [],
        board: null,
        startedAt: '',
      },
      turn: {
        spotlight: 'players',
        status: estado.narrating ? 'thinking' : 'idle',
        pending: null,
        queue: [],
        freeMoves: 0,
        activated: [],
        suggestions: estado.suggestions,
        error: null,
      },
      fear: 0,
      session: { number: 1, lastActivityAt: '' },
      chapter: { number: 1, title: '' },
      countdowns: [],
      journal: [],
      shortRests: 0,
      frame: 'libre',
      premise: '',
      avoid: '',
      cover: '',
      code: 'CODE',
      createdAt: '',
      updatedAt: '',
    };
    return {
      id: 'mesa',
      store: {
        get: () => ({ messages: [], view, hasMore: false, live: null, connected: true, error: null }),
        subscribe: () => () => undefined,
        open: () => undefined,
        close: () => undefined,
        loadMore: async () => undefined,
      },
      me: { id: '42', name: 'Ana', avatar: null, isAdmin: false },
      ix: null,
      view,
      mine,
      isOwner: true,
      narrating: estado.narrating,
      pending: null,
      pendingIsMine: false,
      act: {
        say: async () => true,
        attack: async () => true,
        walk: async () => true,
        use: async () => true,
        roll: async () => true,
        help: async () => true,
        unroll: async () => true,
        defend: async () => true,
        rest: async (rest: string) => {
          estado.restCalls.push(rest);
          return true;
        },
        restMoves: async () => true,
        restFinish: async () => true,
        death: async () => true,
        undo: async () => true,
        retry: async () => true,
        resume: async () => true,
        level: async () => true,
        adjust: async () => true,
        editCharacter: async () => true,
      },
      sending: estado.sending,
      pick: null,
      setPick: () => undefined,
      voz: { stop: () => undefined, playingMessageId: null, playbackFailure: null, play: () => undefined },
    };
  },
}));

vi.mock('../src/web/store/table.ts', () => ({
  useSlice: (_store: unknown, selector: (state: Record<string, unknown>) => unknown) =>
    selector({ connected: true, side: 0, messages: [], hasMore: false, live: null }),
}));

vi.mock('../src/web/table/intencion.ts', () => ({
  leerIntencion: () => estado.intencion,
  quitarCasilla: () => {
    estado.intencion = null;
  },
  useIntencionCasilla: () => estado.intencion,
}));

vi.mock('../src/web/table/Barra.tsx', () => ({ Barra: () => null }));
vi.mock('../src/web/table/Cronica.tsx', () => ({
  Cronica: () => null,
  luzDeMesa: () => 'neutro',
}));
vi.mock('../src/web/table/Dados.tsx', () => ({ Dados: () => null }));
vi.mock('../src/web/table/FranjaPersonaje.tsx', () => ({
  ElegirPersonaje: () => null,
  FranjaPersonaje: () => createElement('div', { 'data-franja': '1' }),
}));
vi.mock('../src/web/table/Mano.tsx', () => ({
  Mano: () => createElement('div', { 'data-mano': '1' }),
}));
vi.mock('../../src/lib/use-capabilities.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/use-capabilities.ts')>();
  return { ...real, useCapabilities: () => null };
});

import { Caja } from '../src/web/table/Caja.tsx';
import { Mesa } from '../src/web/table/Mesa.tsx';
import { PanelDescanso } from '../src/web/table/PanelEspera.tsx';
import { useMesa } from '../src/web/store/mesa.tsx';

beforeEach(() => {
  estado.mineStatus = 'down';
  estado.companions = [];
  estado.members = 1;
  estado.narrating = false;
  estado.sending = false;
  estado.suggestions = [];
  estado.intencion = null;
  estado.restCalls = [];
});

describe('mesa con el personaje inconsciente', () => {
  test('solo: cierre con aviso, botón de descanso largo, franja y sin caja', () => {
    const html = renderToStaticMarkup(createElement(Mesa));
    expect(html).toContain('class="mesa__cierre"');
    expect(html).toContain('role="status"');
    expect(html).toContain(
      'Kael está inconsciente y no queda nadie en pie. Despierta al terminar un descanso largo.',
    );
    expect(html).toContain('Descanso largo</span>');
    expect(html).toContain('data-franja="1"');
    expect(html).not.toContain('class="caja"');
    expect(html).not.toContain('data-mano="1"');
    expect(html).not.toContain('disabled');
  });

  test('solo con el DJ narrando: el botón de descanso largo queda apagado', () => {
    estado.narrating = true;
    const html = renderToStaticMarkup(createElement(Mesa));
    expect(html).toContain('Descanso largo</span>');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Descanso largo<\/span>/);
  });

  test('con un compañero de pie: aviso sin botón y la caja sigue entre jugadores', () => {
    estado.companions = [{ id: 'mira', name: 'Mira', status: 'alive' }];
    estado.members = 2;
    estado.suggestions = ['Atacar', 'Esconderse'];
    estado.intencion = { id: 1, square: { x: 1, y: 2 }, texto: 'Mover' };
    const html = renderToStaticMarkup(createElement(Mesa));
    expect(html).toContain(
      'Kael está inconsciente. Despierta si alguien le cura 1 PV o al terminar un descanso largo.',
    );
    expect(html).not.toContain('Kael está inconsciente y no queda nadie en pie.');
    expect(html).not.toContain('Descanso largo</span>');
    expect(html).toContain('class="caja"');
    expect(html).toContain('aria-label="Entre jugadores"');
    expect(html).toMatch(/<button[^>]*aria-label="Entre jugadores"[^>]*aria-pressed="true"[^>]*disabled=""/);
    expect(html).not.toContain('A la casilla marcada');
    expect(html).not.toContain('Atacar');
    expect(html).not.toContain('Esconderse');
  });
});

describe('caja con el personaje inconsciente', () => {
  test('todo va entre jugadores, con el botón marcado y apagado, sin sugerencias ni casilla', () => {
    estado.members = 2;
    estado.suggestions = ['Abrir la puerta', 'Correr'];
    estado.intencion = { id: 2, square: { x: 3, y: 4 }, texto: 'Ir' };
    const html = renderToStaticMarkup(createElement(Caja));
    expect(html).toContain('placeholder="Solo lo leen los jugadores"');
    expect(html).toMatch(/<button[^>]*aria-label="Entre jugadores"[^>]*aria-pressed="true"[^>]*disabled=""/);
    expect(html).not.toContain('Abrir la puerta');
    expect(html).not.toContain('Correr');
    expect(html).not.toContain('A la casilla marcada');
  });
});

describe('panel de descanso', () => {
  const panel = (choices: Record<string, null>) => {
    const { view, mine, act } = useMesa();
    return renderToStaticMarkup(
      createElement(PanelDescanso, {
        pending: { type: 'rest', id: 'r1', rest: 'long', callId: null, choices },
        view: view!,
        objetivo: mine,
        characterId: undefined,
        isOwner: true,
        act,
        sending: false,
        onResponder: () => undefined,
      }),
    );
  };

  test('a solas y sin elegir no dice que ya eligieron todos ni ofrece terminar sin esperar', () => {
    const html = panel({ kael: null });
    expect(html).toContain('Confirmar');
    expect(html).not.toContain('Ya eligieron todos');
    expect(html).not.toContain('Terminar sin esperar');
  });

  test('con otra persona pendiente la nombra y deja terminar sin esperar', () => {
    estado.companions = [{ id: 'mira', name: 'Mira', status: 'alive' }];
    estado.members = 2;
    const html = panel({ kael: null, mira: null });
    expect(html).toContain('Falta ');
    expect(html).toContain('Terminar sin esperar');
  });
});
