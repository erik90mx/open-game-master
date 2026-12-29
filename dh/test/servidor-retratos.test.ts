import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import { openDatabase } from '../src/server/db.ts';
import type { CampaignView, LiveEvent } from '../src/shared/types.ts';
import {
  authHeaders,
  createCampaign,
  createCharacter,
  makeDraft,
  makeTestApp,
} from './servidor-fixture.ts';
import { waitFor } from './juego-base.ts';

const jsonHeaders = (token: string) =>
  authHeaders(token, { 'content-type': 'application/json' });

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

interface PortraitBody {
  id: string;
  url: string;
  at: string;
}

type TestApp = ReturnType<typeof makeTestApp>['app'];

async function upload(
  app: TestApp,
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
  contentType = 'application/octet-stream',
): Promise<Response> {
  return app.request('/dh/api/portraits', {
    method: 'POST',
    headers: authHeaders(token, { 'content-type': contentType }),
    body: bytes,
  });
}

async function uploadOk(
  app: TestApp,
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
  contentType = 'application/octet-stream',
): Promise<PortraitBody> {
  const response = await upload(app, token, bytes, contentType);
  expect(response.status).toBe(201);
  return (await response.json()) as PortraitBody;
}

async function responseBytes(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer());
}

async function createWithPortrait(
  app: TestApp,
  token: string,
  name: string,
  portrait: string | null,
): Promise<Response> {
  return app.request('/dh/api/characters', {
    method: 'POST',
    headers: jsonHeaders(token),
    body: JSON.stringify(makeDraft(name, { portrait })),
  });
}

function clearedEvent(events: LiveEvent[], characterId: string): boolean {
  return events.some((event) => {
    if (event.type === 'patch') {
      if (
        event.characters?.some(
          (entry) => entry.character.id === characterId && entry.character.portrait === null,
        )
      ) {
        return true;
      }
      const whole = event.set.characters;
      return (
        Array.isArray(whole) &&
        whole.some(
          (entry) => entry.character.id === characterId && entry.character.portrait === null,
        )
      );
    }
    if (event.type === 'reset') {
      return event.view.characters.some(
        (entry) => entry.character.id === characterId && entry.character.portrait === null,
      );
    }
    return false;
  });
}

describe('retratos en el servidor', () => {
  test('sube los tres tipos y devuelve los mismos bytes con sus cabeceras', async () => {
    const { app, live } = makeTestApp();
    try {
      const cases: { mime: string; bytes: Uint8Array<ArrayBuffer>; header: string }[] = [
        { mime: 'image/jpeg', bytes: JPEG, header: 'image/jpeg' },
        { mime: 'image/png', bytes: PNG, header: 'image/jpeg' },
        { mime: 'image/webp', bytes: WEBP, header: 'application/octet-stream' },
      ];
      for (const entry of cases) {
        const uploaded = await uploadOk(app, 'tok-ana', entry.bytes, entry.header);
        expect(uploaded.id).toBeTruthy();
        expect(uploaded.at).toBeTruthy();
        expect(uploaded.url).toBe(`/dh/api/portraits/${uploaded.id}`);

        const downloaded = await app.request(uploaded.url, {
          headers: authHeaders('tok-beto'),
        });
        expect(downloaded.status).toBe(200);
        expect(downloaded.headers.get('content-type')).toBe(entry.mime);
        expect(downloaded.headers.get('content-security-policy')).toBe(
          "default-src 'none'; sandbox",
        );
        expect(downloaded.headers.get('cache-control')).toBe(
          'private, max-age=31536000, immutable',
        );
        expect(await responseBytes(downloaded)).toEqual(entry.bytes);
      }
    } finally {
      live.close();
    }
  });

  test('rechaza tipo mentido, texto, vacío y más de 1 MB', async () => {
    const { app, live } = makeTestApp();
    try {
      const disguised = await upload(
        app,
        'tok-ana',
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
        'image/jpeg',
      );
      expect(disguised.status).toBe(400);
      expect(await disguised.json()).toEqual({
        error: 'Ese archivo no es una imagen JPG, PNG o WebP.',
      });

      const text = await upload(
        app,
        'tok-ana',
        new TextEncoder().encode('esto no es una imagen'),
        'image/png',
      );
      expect(text.status).toBe(400);
      expect(await text.json()).toEqual({
        error: 'Ese archivo no es una imagen JPG, PNG o WebP.',
      });

      const empty = await upload(app, 'tok-ana', new Uint8Array(0), 'image/webp');
      expect(empty.status).toBe(400);
      expect(await empty.json()).toEqual({
        error: 'Ese archivo no es una imagen JPG, PNG o WebP.',
      });

      const huge = new Uint8Array(1024 * 1024 + 1);
      huge.set(PNG);
      const over = await upload(app, 'tok-ana', huge, 'image/png');
      expect(over.status).toBe(413);
      expect(await over.json()).toEqual({
        error: 'La imagen pesa demasiado. El máximo es 1 MB.',
      });

      const list = await app.request('/dh/api/portraits', {
        headers: authHeaders('tok-ana'),
      });
      expect(await list.json()).toEqual({ portraits: [] });
      const missing = await app.request('/dh/api/portraits/no-existe', {
        headers: authHeaders('tok-ana'),
      });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'La imagen no existe.' });
      expect(missing.headers.get('cache-control')).toBe('no-store');
    } finally {
      live.close();
    }
  });

  test('todas las rutas piden sesión', async () => {
    const { app, live } = makeTestApp();
    try {
      const portrait = await uploadOk(app, 'tok-ana', PNG);
      const requests = [
        app.request('/dh/api/portraits'),
        app.request('/dh/api/portraits', {
          method: 'POST',
          headers: { 'content-type': 'image/png' },
          body: PNG,
        }),
        app.request(portrait.url),
        app.request(portrait.url, { method: 'DELETE' }),
      ];
      for (const response of await Promise.all(requests)) {
        expect(response.status).toBe(401);
      }
    } finally {
      live.close();
    }
  });

  test('la lista no mezcla usuarios y va de la más nueva a la más vieja', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const first = await uploadOk(app, 'tok-ana', JPEG);
      const second = await uploadOk(app, 'tok-ana', PNG);
      const other = await uploadOk(app, 'tok-beto', WEBP);

      const anaRes = await app.request('/dh/api/portraits', {
        headers: authHeaders('tok-ana'),
      });
      const ana = (await anaRes.json()) as { portraits: PortraitBody[] };
      expect(ana.portraits.map((entry) => entry.id)).toEqual([second.id, first.id]);
      expect(ana.portraits[0]!.url).toBe(second.url);
      expect(Object.keys(ana.portraits[0]!).sort()).toEqual(['at', 'id', 'url']);
      expect(anaRes.headers.get('cache-control')).toBe('no-store');

      const beto = (await (
        await app.request('/dh/api/portraits', {
          headers: authHeaders('tok-beto'),
        })
      ).json()) as { portraits: PortraitBody[] };
      expect(beto.portraits.map((entry) => entry.id)).toEqual([other.id]);

      expect(db.countPortraits('42')).toBe(2);
      expect(db.countPortraits('7')).toBe(1);
      const listed = db.listPortraits('42');
      expect(listed).toHaveLength(2);
      expect('bytes' in (listed[0] as unknown as Record<string, unknown>)).toBe(false);
      expect(db.getPortrait(second.id)!.bytes).toEqual(PNG);
    } finally {
      live.close();
    }
  });

  test('tope de 40 imágenes propias', async () => {
    const { app, live } = makeTestApp();
    try {
      for (let index = 0; index < 40; index += 1) {
        await uploadOk(app, 'tok-ana', PNG);
      }
      const blocked = await upload(app, 'tok-ana', JPEG);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: 'Ya tienes 40 imágenes. Borra una para subir otra.',
      });

      const other = await uploadOk(app, 'tok-beto', JPEG);
      expect(other.id).toBeTruthy();

      const list = (await (
        await app.request('/dh/api/portraits', {
          headers: authHeaders('tok-ana'),
        })
      ).json()) as { portraits: PortraitBody[] };
      const removed = await app.request(`/dh/api/portraits/${list.portraits[0]!.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(removed.status).toBe(200);
      const after = await uploadOk(app, 'tok-ana', WEBP);
      expect(after.id).toBeTruthy();
    } finally {
      live.close();
    }
  });

  test('un personaje solo puede usar retratos propios existentes', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const own = await uploadOk(app, 'tok-ana', PNG);
      const foreign = await uploadOk(app, 'tok-beto', JPEG);

      const created = await createWithPortrait(app, 'tok-ana', 'Kael', own.url);
      expect(created.status).toBe(200);
      const createdBody = (await created.json()) as { character: { id: string; portrait: string | null } };
      expect(createdBody.character.portrait).toBe(own.url);
      expect(db.getCharacter(createdBody.character.id)!.portrait).toBe(own.url);

      for (const portrait of [foreign.url, '/dh/api/portraits/no-existe']) {
        const rejected = await createWithPortrait(app, 'tok-ana', 'Mala', portrait);
        expect(rejected.status).toBe(400);
        expect(await rejected.json()).toEqual({ error: 'Esa imagen no existe.' });
      }

      const external = await createWithPortrait(app, 'tok-ana', 'Externa', '/assets/retrato.png');
      expect(external.status).toBe(200);

      const patchForeign = await app.request(
        `/dh/api/characters/${createdBody.character.id}`,
        {
          method: 'PATCH',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ portrait: foreign.url }),
        },
      );
      expect(patchForeign.status).toBe(400);
      expect(await patchForeign.json()).toEqual({ error: 'Esa imagen no existe.' });
      expect(db.getCharacter(createdBody.character.id)!.portrait).toBe(own.url);

      const patchMissing = await app.request(
        `/dh/api/characters/${createdBody.character.id}`,
        {
          method: 'PATCH',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ portrait: '/dh/api/portraits/otro' }),
        },
      );
      expect(patchMissing.status).toBe(400);

      const patchOwn = await app.request(
        `/dh/api/characters/${createdBody.character.id}`,
        {
          method: 'PATCH',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ portrait: own.url }),
        },
      );
      expect(patchOwn.status).toBe(200);
      expect(db.getCharacter(createdBody.character.id)!.portrait).toBe(own.url);

      const patchOther = await app.request(
        `/dh/api/characters/${createdBody.character.id}`,
        {
          method: 'PATCH',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ portrait: '/assets/otro.png' }),
        },
      );
      expect(patchOther.status).toBe(200);
      expect(db.getCharacter(createdBody.character.id)!.portrait).toBe('/assets/otro.png');
    } finally {
      live.close();
    }
  });

  test('borrar un retrato limpia los personajes y publica la vista de cada partida', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const portrait = await uploadOk(app, 'tok-ana', PNG);
      const campaignA = await createCampaign(app, 'tok-ana', 'A');
      const campaignB = await createCampaign(app, 'tok-ana', 'B');
      const charA = await createCharacter(app, 'tok-ana', 'Kael');
      const charB = await createCharacter(app, 'tok-ana', 'Lía');
      for (const [campaignId, charId] of [
        [campaignA.id, charA.id],
        [campaignB.id, charB.id],
      ] as const) {
        const set = await app.request(`/dh/api/characters/${charId}`, {
          method: 'PATCH',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ portrait: portrait.url }),
        });
        expect(set.status).toBe(200);
        const seat = await app.request(`/dh/api/campaigns/${campaignId}/seat`, {
          method: 'POST',
          headers: jsonHeaders('tok-ana'),
          body: JSON.stringify({ characterId: charId }),
        });
        expect(seat.status).toBe(200);
      }
      const old = '2000-01-01T00:00:00.000Z';
      db.tx(() => {
        for (const charId of [charA.id, charB.id]) {
          const stored = db.getCharacter(charId)!;
          stored.updatedAt = old;
          db.saveCharacter(stored);
        }
      });

      const eventsA: LiveEvent[] = [];
      const eventsB: LiveEvent[] = [];
      const unsubA = live.subscribe(campaignA.id, '42', (event) => {
        eventsA.push(event);
      });
      const unsubB = live.subscribe(campaignB.id, '42', (event) => {
        eventsB.push(event);
      });

      const deleted = await app.request(portrait.url, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(deleted.status).toBe(200);
      const body = (await deleted.json()) as { ok: boolean; cleared: string[] };
      expect(body.ok).toBe(true);
      expect([...body.cleared].sort()).toEqual([charA.id, charB.id].sort());

      for (const charId of [charA.id, charB.id]) {
        const stored = db.getCharacter(charId)!;
        expect(stored.portrait).toBeNull();
        expect(stored.updatedAt).not.toBe(old);
      }
      expect(db.getPortrait(portrait.id)).toBeNull();

      await waitFor(() => clearedEvent(eventsA, charA.id) && clearedEvent(eventsB, charB.id));
      const viewA = (await (
        await app.request(`/dh/api/campaigns/${campaignA.id}`, {
          headers: authHeaders('tok-ana'),
        })
      ).json()) as CampaignView;
      expect(viewA.characters.find((entry) => entry.character.id === charA.id)?.character.portrait).toBeNull();

      unsubA();
      unsubB();
    } finally {
      live.close();
    }
  });

  test('borrar un retrato ajeno o inexistente da 404', async () => {
    const { app, live } = makeTestApp();
    try {
      const portrait = await uploadOk(app, 'tok-ana', PNG);
      const foreignDelete = await app.request(portrait.url, {
        method: 'DELETE',
        headers: authHeaders('tok-beto'),
      });
      expect(foreignDelete.status).toBe(404);
      expect(await foreignDelete.json()).toEqual({ error: 'La imagen no existe.' });

      const missing = await app.request('/dh/api/portraits/no-existe', {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'La imagen no existe.' });

      const still = await app.request(portrait.url, {
        headers: authHeaders('tok-ana'),
      });
      expect(still.status).toBe(200);
    } finally {
      live.close();
    }
  });

  test('deshacer un turno conserva el retrato nuevo', async () => {
    const { app, db, table, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'Retratos');
      const character = await createCharacter(app, 'tok-ana', 'Kael');
      const seat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ characterId: character.id }),
      });
      expect(seat.status).toBe(200);
      table.snapshot(campaign.id, 'input');

      const portrait = await uploadOk(app, 'tok-ana', WEBP);
      const patch = await app.request(`/dh/api/characters/${character.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ portrait: portrait.url }),
      });
      expect(patch.status).toBe(200);
      expect(db.getCharacter(character.id)!.portrait).toBe(portrait.url);

      const undo = await app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
        method: 'POST',
        headers: authHeaders('tok-ana'),
      });
      expect(undo.status).toBe(202);
      const body = (await undo.json()) as { view: CampaignView };
      expect(db.getCharacter(character.id)!.portrait).toBe(portrait.url);
      expect(
        body.view.characters.find((entry) => entry.character.id === character.id)?.character
          .portrait,
      ).toBe(portrait.url);
    } finally {
      live.close();
    }
  });

  test('una base en versión 1 con datos migra sin perderlos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-retratos-'));
    const file = join(dir, 'mesa.db');
    try {
      const raw = new DatabaseSync(file);
      raw.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO meta(key, value) VALUES('schema_version', '1');
        INSERT INTO meta(key, value) VALUES('migration:1', 'applied');
        CREATE TABLE campaigns (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          owner_id TEXT NOT NULL,
          status TEXT NOT NULL,
          doc TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          deleted_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE characters (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          campaign_id TEXT,
          doc TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      raw
        .prepare(
          `INSERT INTO campaigns(id, code, owner_id, status, doc, version, deleted_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          'c1',
          'ABCDEF',
          '42',
          'lobby',
          JSON.stringify({ id: 'c1', title: 'Antigua', status: 'lobby', updatedAt: '2020-01-01T00:00:00.000Z' }),
          1,
          '2020-01-01T00:00:00.000Z',
        );
      raw
        .prepare(
          `INSERT INTO characters(id, user_id, campaign_id, doc, updated_at)
           VALUES(?, ?, NULL, ?, ?)`,
        )
        .run(
          'ch1',
          '42',
          JSON.stringify({
            id: 'ch1',
            userId: '42',
            campaignId: null,
            name: 'Viejo',
            portrait: '/viejo.png',
            updatedAt: '2020-01-01T00:00:00.000Z',
          }),
          '2020-01-01T00:00:00.000Z',
        );
      raw.close();

      const db = openDatabase(file);
      try {
        expect(db.getMeta('schema_version')).toBe('3');
        expect(db.getMeta('migration:2')).toBe('applied');
        expect(db.getMeta('migration:3')).toBe('applied');
        expect(db.getCampaign('c1')!.title).toBe('Antigua');
        expect(db.getCharacter('ch1')!.name).toBe('Viejo');
        expect(db.getCharacter('ch1')!.portrait).toBe('/viejo.png');
        expect(db.countPortraits('42')).toBe(0);
        db.insertPortrait({
          id: 'p1',
          userId: '42',
          mime: 'image/png',
          bytes: PNG,
          at: '2024-01-01T00:00:00.000Z',
        });
        expect(db.getPortrait('p1')!.bytes).toEqual(PNG);
      } finally {
        db.close();
      }

      const reopened = openDatabase(file);
      try {
        expect(reopened.getPortrait('p1')!.bytes).toEqual(PNG);
        expect(reopened.listPortraits('42').map((entry) => entry.id)).toEqual(['p1']);
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
