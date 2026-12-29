import { afterEach, describe, expect, test, vi } from 'vitest';
import { authHeaders, fakeGame, makeTestApp } from './servidor-fixture.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('sesión y cabeceras', () => {
  test('sin token no llama al juego', async () => {
    const { app, game } = makeTestApp();
    const me = await app.request('/dh/api/me');
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ user: null, voice: false });

    const campaigns = await app.request('/dh/api/campaigns');
    expect(campaigns.status).toBe(401);
    const body = (await campaigns.json()) as { error: string };
    expect(body.error).toMatch(/sesión/i);
    expect(game.calls).toHaveLength(0);
  });

  test('reenvía solo la cookie odm_session y cachea 60 s por token', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { app, game } = makeTestApp();
    const first = await app.request('/dh/api/me', {
      headers: { cookie: 'otra=1; odm_session=tok-ana; idioma=es' },
    });
    expect(first.status).toBe(200);
    const body = (await first.json()) as { user: { id: string; name: string } };
    expect(body.user.id).toBe('42');
    expect(typeof body.user.id).toBe('string');
    expect(body.user.name).toBe('Ana');
    expect(game.calls).toHaveLength(1);
    expect(game.calls[0]!.url).toBe('http://127.0.0.1:3005/api/auth/me');
    expect(game.calls[0]!.cookie).toBe('odm_session=tok-ana');
    expect(game.calls[0]!.authorization).toBeNull();

    await app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    expect(game.calls).toHaveLength(1);

    vi.setSystemTime(1_059_000);
    await app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    expect(game.calls).toHaveLength(1);

    vi.setSystemTime(1_061_000);
    game.users.set('tok-ana', { id: '42', username: 'Ana nueva', avatar: null, isAdmin: false });
    const refreshed = await app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    const refreshedBody = (await refreshed.json()) as { user: { name: string } };
    expect(refreshedBody.user.name).toBe('Ana nueva');
    expect(game.calls).toHaveLength(2);
  });

  test('reenvía Authorization si no hay cookie y no llama si el juego da 401', async () => {
    const { app, game } = makeTestApp();
    const withAuth = await app.request('/dh/api/me', {
      headers: { authorization: 'Bearer tok-beto', cookie: 'otra=no' },
    });
    expect(withAuth.status).toBe(200);
    const body = (await withAuth.json()) as { user: { id: string; name: string } };
    expect(body.user.id).toBe('7');
    expect(body.user.name).toBe('Beto');
    expect(game.calls).toHaveLength(1);
    expect(game.calls[0]!.authorization).toBe('Bearer tok-beto');
    expect(game.calls[0]!.cookie).toBeNull();

    const invalid = await app.request('/dh/api/campaigns', {
      headers: { authorization: 'Bearer token-malo' },
    });
    expect(invalid.status).toBe(401);
    expect(game.calls).toHaveLength(2);
  });

  test('juego caído devuelve 503 con el mensaje pedido', async () => {
    const game = fakeGame();
    game.down = true;
    const { app } = makeTestApp({ game });
    const response = await app.request('/dh/api/me', {
      headers: authHeaders('tok-ana'),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'No se pudo revisar tu sesión: el sitio de 5e no contesta.',
    });

    game.down = false;
    game.failStatus = 500;
    const broken = await app.request('/dh/api/campaigns', {
      headers: authHeaders('tok-ana'),
    });
    expect(broken.status).toBe(503);
    expect(((await broken.json()) as { error: string }).error).toMatch(/no contesta/);
  });

  test('Origin de otro host rechaza mutaciones y el mismo host las permite', async () => {
    const { app } = makeTestApp();
    const rejected = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        origin: 'https://evil.example',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ frame: 'libre', premise: '' }),
    });
    expect(rejected.status).toBe(403);

    const accepted = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        origin: 'http://localhost',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ frame: 'libre', premise: '' }),
    });
    expect(accepted.status).toBe(200);

    const forwarded = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        origin: 'https://mesa.example',
        'x-forwarded-host': 'mesa.example, proxy.interno',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ frame: 'libre', premise: '' }),
    });
    expect(forwarded.status).toBe(200);

    const forwardedMismatch = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-beto', {
        origin: 'https://evil.example',
        'x-forwarded-host': 'mesa.example',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ frame: 'libre', premise: '' }),
    });
    expect(forwardedMismatch.status).toBe(403);
  });

  test('cabeceras y contenido gzip con ETag', async () => {
    const { app, content } = makeTestApp();
    const health = await app.request('/dh/api/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('referrer-policy')).toBe('same-origin');
    expect(health.headers.get('cache-control')).toBe('no-store');
    const body = (await health.json()) as { ok: boolean; version: string };
    expect(body.ok).toBe(true);
    expect(body.version).toBeTruthy();

    const frames = await app.request('/dh/api/frames');
    expect(frames.status).toBe(200);
    expect(frames.headers.get('cache-control')).toBe('private, no-cache');
    expect(frames.headers.get('etag')).toBeTruthy();
    expect(Array.isArray(await frames.json())).toBe(true);

    const contentRes = await app.request('/dh/api/content');
    expect(contentRes.status).toBe(200);
    expect(contentRes.headers.get('content-encoding')).toBe('gzip');
    expect(contentRes.headers.get('etag')).toBe(content.etag);
    expect(contentRes.headers.get('cache-control')).toBe('private, no-cache');
    const raw = await contentRes.arrayBuffer();
    const { gunzipSync } = await import('node:zlib');
    const parsed = JSON.parse(gunzipSync(new Uint8Array(raw)).toString('utf8')) as Record<string, unknown>;
    expect(Array.isArray(parsed.classes)).toBe(true);
    expect(parsed.adversaries).toBeUndefined();
    expect(parsed.environments).toBeUndefined();
    expect(parsed.retratos).toBeTruthy();

    const cached = await app.request('/dh/api/content', {
      headers: { 'if-none-match': content.etag },
    });
    expect(cached.status).toBe(304);
  });
});
