import { describe, expect, test } from 'vitest';
import type { Aviso, Puente } from '../src/server/puente-tipos.ts';
import {
  authHeaders,
  createCampaign,
  fakeGame,
  makeTestApp,
} from './servidor-fixture.ts';
import type { FakeGame } from './servidor-fixture.ts';

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });

function fakePuente(options: { vivo?: boolean; lanza?: boolean } = {}) {
  const avisos: Aviso[] = [];
  const puente: Puente = {
    vivo: options.vivo ?? true,
    actualiza: async () => undefined,
    admins: () => new Set<string>(),
    avisa: (lista) => {
      if (options.lanza) throw new Error('puente roto');
      avisos.push(...lista);
    },
    vistos: () => undefined,
    uso: () => undefined,
    cierra: () => undefined,
  };
  return { puente, avisos };
}

interface FriendsGame {
  game: FakeGame;
  setFriends: (value: unknown) => void;
}

function gameWithFriends(initial: unknown = { friends: [] }): FriendsGame {
  const game = fakeGame();
  const base = game.fetch;
  let response: unknown = initial;
  game.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/api/friends')) {
      const headers = new Headers(init?.headers);
      game.calls.push({
        url,
        cookie: headers.get('cookie'),
        authorization: headers.get('authorization'),
        headers,
      });
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return base(input, init);
  }) as typeof fetch;
  return {
    game,
    setFriends: (value) => {
      response = value;
    },
  };
}

describe('amigos e invitaciones', () => {
  test('GET /amigos/partidas lista solo las partidas donde soy miembro', async () => {
    const { game } = gameWithFriends();
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'De Ana');
    await createCampaign(app, 'tok-beto', 'De Beto');

    const ana = await app.request('/dh/api/amigos/partidas', {
      headers: authHeaders('tok-ana'),
    });
    expect(ana.status).toBe(200);
    expect(await ana.json()).toEqual({
      campaigns: [{ id: campaign.id, title: 'De Ana' }],
    });

    const betoBefore = await app.request('/dh/api/amigos/partidas', {
      headers: authHeaders('tok-beto'),
    });
    expect(((await betoBefore.json()) as { campaigns: unknown[] }).campaigns).toHaveLength(1);

    await app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    const betoAfter = await app.request('/dh/api/amigos/partidas', {
      headers: authHeaders('tok-beto'),
    });
    const body = (await betoAfter.json()) as { campaigns: { id: string; title: string }[] };
    expect(body.campaigns).toEqual(
      expect.arrayContaining([{ id: campaign.id, title: 'De Ana' }]),
    );
    expect(body.campaigns).toHaveLength(2);
    live.close();
  });

  test('invita a un amigo confirmado con la cookie de quien pide y avisa con friend_invite', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '7' }] });
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Mesa de Ana');

    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: {
        cookie: 'otra=1; odm_session=tok-ana; idioma=es',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ friendUserId: '7', campaignId: campaign.id }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const llamada = friends.game.calls.find((call) => call.url.endsWith('/api/friends'));
    expect(llamada?.url).toBe('http://127.0.0.1:3005/api/friends');
    expect(llamada?.cookie).toBe('odm_session=tok-ana');
    expect(bridge.avisos).toEqual([
      {
        userId: '7',
        kind: 'friend_invite',
        body: 'Ana te invita a la partida «Mesa de Ana».',
        href: `/dh/unirme/${campaign.code}`,
        campaignId: campaign.id,
      },
    ]);
    live.close();
  });

  test('exige ser miembro de la partida', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '42' }] });
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Ajena');
    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ friendUserId: '42', campaignId: campaign.id }),
    });
    expect(response.status).toBe(404);
    expect(friends.game.calls.some((call) => call.url.endsWith('/api/friends'))).toBe(false);
    expect(bridge.avisos).toHaveLength(0);
    live.close();
  });

  test('no invita si la amistad no está confirmada', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '99' }] });
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Solo amigos');
    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ friendUserId: '7', campaignId: campaign.id }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toMatch(/amig/i);
    expect(bridge.avisos).toHaveLength(0);
    live.close();
  });

  test('no invita si la mesa está llena', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '7' }] });
    const bridge = fakePuente();
    const { app, game, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Llena');
    for (let index = 0; index < 5; index += 1) {
      const token = `tok-extra-${index}`;
      game.users.set(token, {
        id: String(100 + index),
        username: `Extra ${index}`,
        avatar: null,
        isAdmin: false,
      });
      const joined = await app.request('/dh/api/join', {
        method: 'POST',
        headers: json(token),
        body: JSON.stringify({ code: campaign.code }),
      });
      expect(joined.status).toBe(200);
    }
    bridge.avisos.length = 0;
    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ friendUserId: '7', campaignId: campaign.id }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'La mesa está llena (6 personas).' });
    expect(bridge.avisos).toHaveLength(0);
    live.close();
  });

  test('sin puente vivo responde 503 con el mensaje de compartir el código', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '7' }] });
    const bridge = fakePuente({ vivo: false });
    const { app, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Sin puente');
    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ friendUserId: '7', campaignId: campaign.id }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'No se pudo mandar la invitación. Comparte el código de la partida.',
    });
    expect(bridge.avisos).toHaveLength(0);

    const roto = fakePuente({ lanza: true });
    const second = makeTestApp({ game: friends.game, puente: roto.puente });
    const otra = await createCampaign(second.app, 'tok-ana', 'Puente roto');
    const ok = await second.app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ friendUserId: '7', campaignId: otra.id }),
    });
    expect(ok.status).toBe(200);
    second.live.close();
    live.close();
  });

  test('no invita a quien ya está en la partida', async () => {
    const friends = gameWithFriends({ friends: [{ userId: '7' }] });
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ game: friends.game, puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Ya adentro');
    await app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    bridge.avisos.length = 0;
    const response = await app.request('/dh/api/amigos/invita', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ friendUserId: '7', campaignId: campaign.id }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'Ya está en esa partida.' });
    expect(bridge.avisos).toHaveLength(0);
    live.close();
  });
});
