import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import type { CampaignView, CharacterView, ContentPack } from '../src/shared/types.ts';
import { indexContent, mergeSpanish } from '../src/engine/content.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { juegaAlAzar } from '../tools/azar.ts';
import { MensajeCronica } from '../src/web/table/Cronica.tsx';
import { PanelEspera } from '../src/web/table/PanelEspera.tsx';
import { Adversarios } from '../src/web/table/Adversarios.tsx';
import { Grupo } from '../src/web/table/Grupo.tsx';
import { Cuentas } from '../src/web/table/Cuentas.tsx';
import { HojaPersonaje } from '../src/web/sheet/HojaPersonaje.tsx';
import { Red } from '../src/web/kit/Red.tsx';
import { Carta } from '../src/web/kit/Carta.tsx';
import type { Message } from '../src/shared/types.ts';

const estado = vi.hoisted(() => ({
  view: null as CampaignView | null,
  mine: null as CharacterView | null,
  ix: null as ContentIndex | null,
}));

vi.mock('../src/web/store/mesa.tsx', () => ({
  useMesa: () => ({
    id: estado.view?.id ?? 'mesa',
    store: {
      get: () => ({ view: estado.view, messages: [], hasMore: false, live: null, connected: true, error: null }),
      subscribe: () => () => undefined,
      open: () => undefined,
      close: () => undefined,
      loadMore: async () => undefined,
    },
    me: { id: 'u0', name: 'Ana', avatar: null, isAdmin: false },
    ix: estado.ix,
    view: estado.view,
    mine: estado.mine,
    isOwner: true,
    narrating: false,
    pending: estado.view?.turn.pending ?? null,
    pendingIsMine: true,
    act: {
      say: async () => true,
      attack: async () => true,
      use: async () => true,
      roll: async () => true,
      help: async () => true,
      unroll: async () => true,
      defend: async () => true,
      rest: async () => true,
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
    sending: false,
    pick: null,
    setPick: () => undefined,
  }),
}));

vi.mock('../src/web/store/content.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/web/store/content.ts')>();
  return { ...real, useContent: () => estado.ix };
});

beforeAll(() => {
  const base = JSON.parse(readFileSync(new URL('../content/base.json', import.meta.url), 'utf8')) as ContentPack;
  const es = JSON.parse(readFileSync(new URL('../content/es.json', import.meta.url), 'utf8')) as Record<
    string,
    Record<string, unknown>
  >;
  estado.ix = indexContent(mergeSpanish(base, es));
});

describe('web firme', () => {
  test('40 semillas de 60 pasos se pintan sin excepciones ni texto roto', () => {
    const prohibido = /undefined|NaN|\[object Object\]/;
    const activar = (vista: CampaignView) => {
      estado.view = vista;
      const pendiente = vista.turn.pending;
      const objetivo =
        pendiente && 'characterId' in pendiente
          ? vista.characters.find((entrada) => entrada.character.id === pendiente.characterId)
          : undefined;
      estado.mine = objetivo ?? vista.characters[0] ?? null;
    };
    for (let semilla = 1; semilla <= 40; semilla++) {
      const { mensajes, vistas } = juegaAlAzar(semilla, 60);
      const vistaBase = vistas[0] ?? null;
      for (let i = 0; i < mensajes.length; i++) {
        const html = renderToStaticMarkup(
          createElement(MensajeCronica, {
            mensaje: mensajes[i]!,
            view: vistaBase,
          }),
        );
        const texto = html.replace(/<[^>]*>/g, ' ');
        expect(texto, `mensaje ${semilla}:${i}`).not.toMatch(prohibido);
      }
      for (const vista of vistas) {
        activar(vista);
        const piezas = [
          renderToStaticMarkup(createElement(PanelEspera)),
          renderToStaticMarkup(createElement(Adversarios)),
          renderToStaticMarkup(createElement(Grupo)),
          renderToStaticMarkup(createElement(Cuentas)),
        ];
        for (const html of piezas) {
          const texto = html.replace(/<[^>]*>/g, ' ');
          expect(texto, `vista ${semilla}`).not.toMatch(prohibido);
        }
        for (const personaje of vista.characters) {
          const html = renderToStaticMarkup(createElement(HojaPersonaje, { view: personaje }));
          const texto = html.replace(/<[^>]*>/g, ' ');
          expect(texto, `hoja ${semilla}`).not.toMatch(prohibido);
        }
      }
    }
  }, 60000);

  test('Red guarda el error y se recupera cuando cambian las claves', () => {
    const error = new Error('boom');
    const capturado = Red.getDerivedStateFromError(error);
    expect(capturado).toEqual({ error });
    const props = { children: null, tipo: 'pagina' as const, resetKeys: [1] };
    expect(Red.getDerivedStateFromProps({ ...props, resetKeys: [1] }, { error, resetKeys: [1] })).toBeNull();
    expect(Red.getDerivedStateFromProps({ ...props, resetKeys: [2] }, { error, resetKeys: [1] })).toEqual({
      error: null,
      resetKeys: [2],
    });
  });

  test('icono, tipo de mensaje, dominio y distancia desconocidos usan genéricos', () => {
    const evento: Message = {
      id: 'm1',
      seq: 1,
      kind: 'event',
      userId: null,
      characterId: null,
      text: 'Algo raro',
      data: { type: 'event', icon: 'desconocido' as never, lines: ['Algo raro'] },
      at: '',
    };
    const htmlEvento = renderToStaticMarkup(
      createElement(MensajeCronica, {
        mensaje: evento,
        view: null,
      }),
    );
    expect(htmlEvento).toContain('Algo raro');
    const raro: Message = { ...evento, id: 'm2', seq: 2, kind: 'inventado' as never, data: null, text: 'Mensaje raro' };
    const htmlRaro = renderToStaticMarkup(
      createElement(MensajeCronica, {
        mensaje: raro,
        view: null,
      }),
    );
    expect(htmlRaro).toContain('Mensaje raro');
    const htmlCarta = renderToStaticMarkup(
      createElement(Carta, { nombre: 'Carta rara', dominio: 'inventado' as never }),
    );
    expect(htmlCarta).toContain('Carta rara');
    expect(htmlCarta).not.toContain('undefined');
    estado.view = {
      id: 'x',
      title: 'x',
      status: 'playing',
      cover: '',
      frame: '',
      premise: '',
      avoid: '',
      ownerId: 'u0',
      code: 'ABCDEF',
      members: [],
      fear: 0,
      session: { number: 1, lastActivityAt: '' },
      chapter: { number: 1, title: '' },
      scene: {
        id: 's',
        title: '',
        place: '',
        text: '',
        kind: 'combat',
        image: null,
        adversaries: [
          {
            id: 'a1',
            name: 'Bicho',
            type: 'standard',
            text: '',
            health: 'fresh',
            range: 'inventado' as never,
            engaged: [],
            conditions: [],
            defeated: false,
            fate: null,
            portrait: null,
            difficulty: null,
          },
        ],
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
    const htmlAdv = renderToStaticMarkup(createElement(Adversarios));
    expect(htmlAdv).toContain('distancia desconocida');
  });
});
