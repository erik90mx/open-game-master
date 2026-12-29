import { randomUUID } from 'node:crypto';
import { defaultDraft } from '../src/engine/build.ts';
import type { CharacterDraft } from '../src/shared/types.ts';
import { createApp } from '../src/server/app.ts';
import { loadContent } from '../src/server/content.ts';
import { openDatabase } from '../src/server/db.ts';
import { createLive } from '../src/server/live.ts';
import { createTable } from '../src/server/table.ts';

export const content = loadContent();

export interface FakeCall {
  url: string;
  cookie: string | null;
  authorization: string | null;
  headers: Headers;
}

export interface GameUser {
  id: string | number;
  username: string;
  avatar: string | { url: string } | null;
  isAdmin: boolean;
  canCreateCampaigns?: boolean;
  deletionDueAt?: string | null;
  mustChangePassword?: boolean;
}

export interface FakeGame {
  fetch: typeof fetch;
  calls: FakeCall[];
  users: Map<string, GameUser>;
  down: boolean;
  failStatus: number | null;
}

export function fakeGame(): FakeGame {
  const game: FakeGame = {
    fetch: undefined as unknown as typeof fetch,
    calls: [],
    users: new Map<string, GameUser>([
      ['tok-ana', { id: 42, username: 'Ana', avatar: '/assets/ana.png', isAdmin: false }],
      ['tok-beto', { id: '7', username: 'Beto', avatar: null, isAdmin: true }],
    ]),
    down: false,
    failStatus: null,
  };
  game.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const call: FakeCall = {
      url,
      cookie: headers.get('cookie'),
      authorization: headers.get('authorization'),
      headers,
    };
    game.calls.push(call);
    if (game.down) throw new Error('conexión rechazada');
    if (game.failStatus !== null) {
      return new Response(JSON.stringify({ error: 'fallo' }), {
        status: game.failStatus,
        headers: { 'content-type': 'application/json' },
      });
    }
    let token: string | null = null;
    if (call.cookie) {
      const match = /(?:^|;\s*)odm_session=([^;]+)/.exec(call.cookie);
      if (match) token = match[1] ?? null;
    }
    if (!token && call.authorization?.startsWith('Bearer ')) {
      token = call.authorization.slice('Bearer '.length).trim();
    }
    const user = token ? game.users.get(token) : undefined;
    if (!user) {
      return new Response(JSON.stringify({ error: 'sin sesión' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ user }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return game;
}

export interface TestAppOptions {
  game?: FakeGame;
  puente?: import('../src/server/puente-tipos.ts').Puente;
  webDir?: string;
}

export function makeTestApp(options: TestAppOptions = {}) {
  const db = openDatabase(':memory:');
  const live = createLive();
  const game = options.game ?? fakeGame();
  const table = createTable({ db, content, contentFor: () => content, live });
  const app = createApp({
    db,
    content,
    live,
    fetch: game.fetch,
    puente: options.puente,
    webDir: options.webDir,
    config: { llmApiKey: 'CLAVE_SECRETA_NO_SALIR' },
  });
  return { app, db, live, table, game, content };
}

export function authHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return { cookie: `odm_session=${token}`, ...extra };
}

export function makeDraft(name = 'Kael', overrides: Partial<CharacterDraft> = {}): CharacterDraft {
  const classDef = content.ix.pack.classes[0]!;
  const draft = defaultDraft(classDef.id, content.ix, (list) => list[0]!);
  return {
    ...draft,
    name,
    experiences: ['Valiente', 'Curiosa'],
    ...overrides,
  };
}

export async function createCharacter(
  app: ReturnType<typeof createApp>,
  token = 'tok-ana',
  name = 'Kael',
): Promise<{ id: string; name: string }> {
  const response = await app.request('/dh/api/characters', {
    method: 'POST',
    headers: authHeaders(token, { 'content-type': 'application/json' }),
    body: JSON.stringify(makeDraft(name)),
  });
  if (!response.ok) throw new Error(`No se creó el personaje: ${response.status} ${await response.text()}`);
  const body = (await response.json()) as { character: { id: string; name: string } };
  return body.character;
}

export async function createCampaign(
  app: ReturnType<typeof createApp>,
  token = 'tok-ana',
  title = 'Partida de prueba',
): Promise<{ id: string; code: string; title: string }> {
  const response = await app.request('/dh/api/campaigns', {
    method: 'POST',
    headers: authHeaders(token, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      title,
      frame: 'libre',
      premise: 'Una idea para probar el servidor.',
      avoid: '',
    }),
  });
  if (!response.ok) throw new Error(`No se creó la partida: ${response.status} ${await response.text()}`);
  return (await response.json()) as { id: string; code: string; title: string };
}

export function makeMessage(
  campaignId: string,
  seq: number,
  text: string,
  kind: 'player' | 'gm' = 'player',
) {
  void campaignId;
  return {
    id: randomUUID(),
    seq,
    kind,
    userId: '42',
    characterId: null,
    text,
    data: null,
    at: new Date(1_700_000_000_000 + seq * 1000).toISOString(),
  };
}
