import { resolve } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { defaultDraft } from '../src/engine/build.ts';
import { createApp } from '../src/server/app.ts';
import { readConfig } from '../src/server/config.ts';
import { openDatabase } from '../src/server/db.ts';
import type { CampaignView, Character, CharacterView, LiveEvent, User } from '../src/shared/types.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  fakeGame,
  makeTestApp,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';

const jsonHeaders = (token: string, extra: Record<string, string> = {}) =>
  authHeaders(token, { 'content-type': 'application/json', ...extra });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('correcciones del servidor', () => {
  test('la carpeta de datos es siempre una ruta completa', () => {
    expect(readConfig({}).dataDir).toBe(resolve('datos'));
    expect(readConfig({ DATA_DIR: '/datos' }).dataDir).toBe('/datos');
  });

  test('1. auth usa username y user null con 200 es sin sesión', async () => {
    const game = fakeGame();
    let payload: unknown = {
      user: { id: 101, username: 'Zoe', name: 'No usar', avatar: null, isAdmin: false },
    };
    game.fetch = (async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const { app } = makeTestApp({ game });
    const first = await app.request('/dh/api/me', {
      headers: authHeaders('token-zoe'),
    });
    expect(first.status).toBe(200);
    const body = (await first.json()) as { user: { id: string; name: string } };
    expect(body.user.id).toBe('101');
    expect(body.user.name).toBe('Zoe');

    payload = { user: null };
    const second = await app.request('/dh/api/me', {
      headers: authHeaders('token-null'),
    });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ user: null, voice: false });
  });

  test('2. patch ligero por personaje, agrupado en 40 ms y antes de cada message', async () => {
    const { app, live, table } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'Dos');
    const ana = await createCharacter(app, 'tok-ana', 'Ana');
    await app.request('/dh/api/join', {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    const beto = await createCharacter(app, 'tok-beto', 'Beto');
    for (const [token, characterId] of [
      ['tok-ana', ana.id],
      ['tok-beto', beto.id],
    ] as const) {
      const seated = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: jsonHeaders(token),
        body: JSON.stringify({ characterId }),
      });
      expect(seated.status).toBe(200);
    }
    await sleep(60);
    table.updateTable(campaign.id, () => undefined);
    await sleep(55);

    const events: LiveEvent[] = [];
    const unsubscribe = live.subscribe(campaign.id, '42', (event) => {
      events.push(event);
    });

    table.updateTable(campaign.id, (g) => {
      g.pcs.get(ana.id)!.hope = 4;
    });
    await sleep(55);
    expect(events).toHaveLength(1);
    const patch = events[0]!;
    expect(patch.type).toBe('patch');
    if (patch.type !== 'patch') throw new Error('No llegó el patch');
    expect(patch.characters).toHaveLength(1);
    expect(patch.characters![0]!.character.id).toBe(ana.id);
    expect(patch.set.characters).toBeUndefined();
    expect(JSON.stringify(patch).length).toBeLessThan(30_000);

    events.length = 0;
    table.updateTable(campaign.id, (g) => {
      g.c.fear = 1;
    });
    table.updateTable(campaign.id, (g) => {
      g.c.fear = 2;
    });
    expect(events).toHaveLength(0);
    await sleep(55);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('patch');
    if (events[0]!.type === 'patch') expect(events[0]!.set.fear).toBe(2);

    events.length = 0;
    table.updateTable(campaign.id, (g) => {
      g.c.fear = 3;
    });
    table.updateTable(campaign.id, (g) => {
      g.c.fear = 4;
      g.out.push({
        kind: 'player',
        userId: '42',
        characterId: ana.id,
        text: 'Mensaje inmediato',
        data: null,
      });
    });
    expect(events.map((event) => event.type)).toEqual(['patch', 'message']);
    expect(events[0]!.type === 'patch' && events[0]!.set.fear).toBe(4);
    await sleep(50);
    expect(events).toHaveLength(2);

    events.length = 0;
    const third = await createCharacter(app, 'tok-ana', 'Ana 2');
    const reseat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: third.id }),
    });
    expect(reseat.status).toBe(200);
    await sleep(55);
    expect(events).toHaveLength(1);
    const membership = events[0]!;
    expect(membership.type).toBe('patch');
    if (membership.type === 'patch') {
      expect(Array.isArray(membership.set.characters)).toBe(true);
      expect(membership.characters).toBeUndefined();
    }

    unsubscribe();
    live.close();
  });

  test('3. undo conserva a quien llegó después, no mueve personajes de otra partida ni revive ausentes', async () => {
    const { app, db, table } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'A');
    const anaChar = await createCharacter(app, 'tok-ana', 'Ana');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: anaChar.id }),
    });

    table.snapshot(campaign.id, 'input');
    await app.request('/dh/api/join', {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    const betoChar = await createCharacter(app, 'tok-beto', 'Beto');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: betoChar.id }),
    });
    table.updateTable(campaign.id, (g) => {
      g.c.title = 'Cambiada';
      g.c.fear = 3;
    });

    const undoOne = await app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(undoOne.status).toBe(202);
    const afterOne = (await undoOne.json()) as { view: CampaignView };
    expect(afterOne.view.title).toBe('A');
    expect(afterOne.view.fear).toBe(0);
    expect(afterOne.view.members.map((member) => member.userId).sort()).toEqual(['42', '7']);
    expect(db.getCharacter(betoChar.id)!.campaignId).toBe(campaign.id);
    expect(afterOne.view.characters.map((entry) => entry.character.id).sort()).toEqual(
      [anaChar.id, betoChar.id].sort(),
    );

    table.snapshot(campaign.id, 'input');
    const campaignB = await createCampaign(app, 'tok-ana', 'B');
    const blockedMove = await app.request(`/dh/api/campaigns/${campaignB.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: anaChar.id }),
    });
    expect(blockedMove.status).toBe(409);
    db.tx(() => {
      const moved = db.getCharacter(anaChar.id)!;
      moved.campaignId = campaignB.id;
      db.saveCharacter(moved);
      const doc = db.getCampaign(campaign.id)!;
      doc.members = doc.members.filter((member) => member.userId !== '7');
      db.saveCampaign(doc);
      db.removeMember(campaign.id, '7');
      db.raw.prepare('DELETE FROM characters WHERE id = ?').run(betoChar.id);
    });
    table.updateTable(campaign.id, (g) => {
      g.c.fear = 9;
    });

    const undoTwo = await app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(undoTwo.status).toBe(202);
    const afterTwo = (await undoTwo.json()) as { view: CampaignView };
    expect(afterTwo.view.fear).toBe(0);
    expect(afterTwo.view.members.map((member) => member.userId)).toEqual(['42']);
    expect(afterTwo.view.members[0]!.characterId).toBeNull();
    expect(afterTwo.view.characters).toHaveLength(0);
    expect(db.getCharacter(anaChar.id)!.campaignId).toBe(campaignB.id);
    expect(db.getCharacter(betoChar.id)).toBeNull();
  });

  test('4. content/frames con ETag privado, compress en texto y SSE sin comprimir', async () => {
    const { app, content: loaded, live } = makeTestApp();
    const campaign = await createCampaign(app);

    const contentRes = await app.request('/dh/api/content');
    expect(contentRes.status).toBe(200);
    expect(contentRes.headers.get('cache-control')).toBe('private, no-cache');
    expect(contentRes.headers.get('etag')).toBe(loaded.etag);
    const content304 = await app.request('/dh/api/content', {
      headers: { 'if-none-match': loaded.etag },
    });
    expect(content304.status).toBe(304);

    const frames = await app.request('/dh/api/frames');
    expect(frames.status).toBe(200);
    expect(frames.headers.get('cache-control')).toBe('private, no-cache');
    const framesEtag = frames.headers.get('etag');
    expect(framesEtag).toBeTruthy();
    const frames304 = await app.request('/dh/api/frames', {
      headers: { 'if-none-match': framesEtag! },
    });
    expect(frames304.status).toBe(304);

    const viewRes = await app.request(`/dh/api/campaigns/${campaign.id}`, {
      headers: authHeaders('tok-ana', { 'accept-encoding': 'gzip' }),
    });
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers.get('content-encoding')).toBe('gzip');
    await viewRes.arrayBuffer();

    const sse = await app.request(`/dh/api/campaigns/${campaign.id}/events`, {
      headers: authHeaders('tok-ana', { 'accept-encoding': 'gzip' }),
    });
    expect(sse.status).toBe(200);
    expect(sse.headers.get('content-type')).toContain('text/event-stream');
    expect(sse.headers.get('x-accel-buffering')).toBe('no');
    expect(sse.headers.get('content-encoding')).toBeNull();
    const reader = sse.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('"type":"hello"');
    await reader.cancel();
    live.close();
  });

  test('5. sesión obligatoria por defecto salvo health, content, frames y me', async () => {
    const { app, game } = makeTestApp();
    for (const path of [
      '/dh/api/health',
      '/dh/api/content',
      '/dh/api/frames',
      '/dh/api/me',
    ]) {
      const response = await app.request(path);
      expect(response.status).not.toBe(401);
    }
    expect(game.calls).toHaveLength(0);

    const protectedPaths = [
      ['GET', '/dh/api/campaigns'],
      ['GET', '/dh/api/characters'],
      ['POST', '/dh/api/characters/suggest'],
      ['GET', '/dh/api/ruta-nueva'],
    ] as const;
    for (const [method, path] of protectedPaths) {
      const response = await app.request(path, { method });
      expect(response.status).toBe(401);
    }
    expect(game.calls).toHaveLength(0);

    const withSession = await app.request('/dh/api/characters/suggest', {
      headers: authHeaders('tok-ana'),
    });
    expect(withSession.status).not.toBe(401);
  });

  test('6. onError registra método, ruta y pila sin cuerpo, cookie ni cabeceras', async () => {
    const { app, db, live } = makeTestApp();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      db.close();
      const response = await app.request('/dh/api/campaigns', {
        method: 'POST',
        headers: authHeaders('tok-ana', {
          'content-type': 'application/json',
          'x-secreto': 'CABECERA_SECRETA',
        }),
        body: JSON.stringify({
          frame: 'libre',
          premise: 'CUERPO_SECRETO',
        }),
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'Error interno del servidor.' });
      expect(spy).toHaveBeenCalled();
      const logged = spy.mock.calls
        .flat()
        .map((entry) => (entry instanceof Error ? entry.stack ?? entry.message : String(entry)))
        .join('\n');
      expect(logged).toContain('POST');
      expect(logged).toContain('/dh/api/campaigns');
      expect(logged).toMatch(/\n\s+at /);
      expect(logged).not.toContain('CUERPO_SECRETO');
      expect(logged).not.toContain('tok-ana');
      expect(logged).not.toContain('odm_session');
      expect(logged).not.toContain('CABECERA_SECRETA');
    } finally {
      spy.mockRestore();
      live.close();
    }
  });

  test('7. PATCH de personaje valida con el contenido y protege la partida en juego', async () => {
    const { app, db } = makeTestApp();
    const character = await createCharacter(app, 'tok-ana', 'Kael');
    const listResponse = await app.request('/dh/api/characters', {
      headers: authHeaders('tok-ana'),
    });
    const list = (await listResponse.json()) as (CharacterView & { id: string })[];
    const view = list.find((entry) => entry.character.id === character.id)!;
    const current = view.character;

    const unknownWeapon = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ gear: { key: 'weapon:no-existe', move: 'on' } }),
    });
    expect(unknownWeapon.status).toBe(400);
    expect(((await unknownWeapon.json()) as { error: string }).error).toMatch(/llevas|arma|existe/i);

    const ownWeapon = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({
        gear: { key: `weapon:${current.equip.primary}`, move: 'off' },
      }),
    });
    expect(ownWeapon.status).toBe(200);
    const ownWeaponBack = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({
        gear: { key: `weapon:${current.equip.primary}`, move: 'on' },
      }),
    });
    expect(ownWeaponBack.status).toBe(200);

    const cardId = content.ix.pack.cards.find((card) => !current.cards.some((entry) => entry.id === card.id))!.id;
    const unknownCard = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ cards: [...current.cards, { id: cardId, loadout: false }] }),
    });
    expect(unknownCard.status).toBe(400);
    expect(((await unknownCard.json()) as { error: string }).error).toMatch(/carta/i);

    const toggleEffect = view.sheet.features
      .flatMap((feature) => feature.feature.effects)
      .find((effect) => effect.toggle);
    expect(toggleEffect).toBeTruthy();
    const badToggle = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ toggles: ['no-existe'] }),
    });
    expect(badToggle.status).toBe(400);
    const goodToggle = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ toggles: [toggleEffect!.id] }),
    });
    expect(goodToggle.status).toBe(200);

    const tokenFeature = view.sheet.features.find((feature) => feature.tokens);
    expect(tokenFeature).toBeTruthy();
    const badToken = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ tokens: { 'no-existe': 1 } }),
    });
    expect(badToken.status).toBe(400);
    const goodToken = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ tokens: { [tokenFeature!.feature.id]: 1 } }),
    });
    expect(goodToken.status).toBe(200);

    const wizardClass = content.ix.pack.classes.find((entry) => entry.nameEn === 'Wizard')!;
    const wizardDraft = defaultDraft(wizardClass.id, content.ix, (entries) => entries[0]!);
    wizardDraft.name = 'Mago';
    wizardDraft.experiences = ['Sabio', 'Curioso'];
    const wizardResponse = await app.request('/dh/api/characters', {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify(wizardDraft),
    });
    const wizardBody = (await wizardResponse.json()) as { character: Character };
    const wizardList = (await (
      await app.request('/dh/api/characters', { headers: authHeaders('tok-ana') })
    ).json()) as { character: Character; sheet: CharacterView['sheet'] }[];
    const wizardView = wizardList.find(
      (entry) => entry.character.id === wizardBody.character.id,
    )!;
    const capped = wizardView.sheet.features.find(
      (feature) => feature.tokens && feature.tokens.max !== null,
    )!;
    expect(capped).toBeTruthy();
    const overflow = await app.request(`/dh/api/characters/${wizardBody.character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ tokens: { [capped.feature.id]: capped.tokens!.max! + 1 } }),
    });
    expect(overflow.status).toBe(400);
    expect(((await overflow.json()) as { error: string }).error).toMatch(/fichas/i);

    const item = { ...current.items[0]! };
    const tooManyItems = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ items: [{ ...item, qty: 100 }] }),
    });
    expect(tooManyItems.status).toBe(400);
    expect(((await tooManyItems.json()) as { error: string }).error).toMatch(/99|cantidad/i);
    const itemsOk = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ items: [{ ...item, qty: 99 }] }),
    });
    expect(itemsOk.status).toBe(200);

    const campaign = await createCampaign(app, 'tok-ana', 'En juego');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: character.id }),
    });
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.status = 'playing';
      db.saveCampaign(doc);
    });
    for (const body of [
      { gear: { key: `weapon:${current.equip.primary}`, move: 'off' } },
      { cards: current.cards },
      { toggles: [toggleEffect!.id] },
    ]) {
      const allowedInPlay = await app.request(`/dh/api/characters/${character.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify(body),
      });
      expect(allowedInPlay.status).toBe(200);
    }
    const locked = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ tokens: { [tokenFeature!.feature.id]: 1 } }),
    });
    expect(locked.status).toBe(409);
    expect(await locked.json()).toEqual({ error: 'Eso se cambia desde la mesa.' });
    const rename = await app.request(`/dh/api/characters/${character.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ name: 'Kael en mesa', portrait: null, notes: 'Nueva nota' }),
    });
    expect(rename.status).toBe(200);
  });

  test('8. AppDeps limpio, sesión inyectable y sin exportaciones duplicadas', async () => {
    const dbModule = await import('../src/server/db.ts');
    expect('openDb' in dbModule).toBe(false);
    expect('createDb' in dbModule).toBe(false);
    expect('createDatabase' in dbModule).toBe(false);
    expect('loadServerContent' in (await import('../src/server/content.ts'))).toBe(false);
    expect('loadConfig' in (await import('../src/server/config.ts'))).toBe(false);
    const routeModules = await Promise.all([
      import('../src/server/routes/campaigns.ts'),
      import('../src/server/routes/me.ts'),
      import('../src/server/routes/content.ts'),
      import('../src/server/routes/characters.ts'),
    ]);
    for (const module of routeModules) {
      expect('campaignRoutes' in module).toBe(false);
      expect('meRoutes' in module).toBe(false);
      expect('contentRoutes' in module).toBe(false);
      expect('characterRoutes' in module).toBe(false);
    }

    const fixed: User = { id: '9', name: 'Sesión fija', avatar: null, isAdmin: false };
    const app = createApp({
      db: openDatabase(':memory:'),
      content,
      session: () => fixed,
    });
    const me = await app.request('/dh/api/me');
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ user: fixed, voice: false });
  });

  test('10. usar una carta desde la mesa se cobra una vez aunque el DJ llame a usar_rasgo', async () => {
    const guardian = content.ix.pack.classes.find(
      (entry) => entry.domains.includes('valor') && entry.domains.includes('blade'),
    )!;
    const pushCard = content.ix.pack.cards.find((card) => card.name === 'Empujón contundente')!;
    const pushAction = pushCard.feature.actions![0]!;
    const draft = defaultDraft(guardian.id, content.ix, (list) => list[0]!);
    draft.name = 'Kael';
    draft.experiences = ['Valiente', 'Curiosa'];
    const alternatives = content.ix.pack.cards.filter(
      (card) =>
        card.level === 1 &&
        guardian.domains.includes(card.domain) &&
        card.id !== pushCard.id &&
        (card.feature.actions ?? []).length > 0,
    );
    draft.cardIds = [pushCard.id, alternatives[0]!.id];
    if (draft.extraCardId) {
      const extra = alternatives.find((card) => card.id !== draft.cardIds![1]);
      if (extra) draft.extraCardId = extra.id;
    }
    const app = makeJuegoApp({
      steps: [
        {
          calls: [
            {
              name: 'entregar_plan',
              arguments: JSON.stringify({
                titulo: 'Doble cobro',
                gancho: 'Algo pasa.',
                mundo: 'Un lugar.',
                situacion: 'Una situación.',
                frentes: ['Un frente'],
                secretos: ['Un secreto'],
                pnj: ['Alguien'],
                lugares: ['Un sitio'],
                escena_inicial: 'Empieza.',
                tono: 'Aventura',
              }),
            },
          ],
        },
        { text: 'Apertura.' },
        {
          calls: [
            {
              name: 'usar_rasgo',
              arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Empujón contundente' }),
            },
          ],
        },
        { text: 'Kael empuja con fuerza.' },
      ],
    });
    try {
      const campaign = await createCampaign(app.app, 'tok-ana', 'Doble cobro');
      const created = await app.app.request('/dh/api/characters', {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify(draft),
      });
      expect(created.status).toBe(200);
      const createdBody = (await created.json()) as { character: { id: string } };
      const characterId = createdBody.character.id;
      await app.app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ characterId }),
      });
      const started = await app.app.request(`/dh/api/campaigns/${campaign.id}/start`, {
        method: 'POST',
        headers: authHeaders('tok-ana'),
      });
      expect(started.status).toBe(202);
      const waitIdle = async () => {
        let current!: CampaignView;
        await waitFor(async () => {
          const response = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
            headers: authHeaders('tok-ana'),
          });
          expect(response.status).toBe(200);
          current = (await response.json()) as CampaignView;
          return current.turn.status === 'idle' && current.status === 'playing';
        });
        return current;
      };
      await waitIdle();
      const hopeBefore = app.db.getCharacter(characterId)!.hope;
      const used = await app.app.request(`/dh/api/campaigns/${campaign.id}/use`, {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({
          sourceId: pushCard.id,
          actionId: pushAction.id,
          targets: [],
        }),
      });
      expect(used.status).toBe(202);
      await waitIdle();
      expect(app.db.getCharacter(characterId)!.hope).toBe(hopeBefore - 1);
      const firstRequest = app.llm.requests[2]!;
      expect(
        firstRequest.messages.some((message) =>
          (message.content ?? '').includes('La mesa ya aplicó todo esto: solo nárralo.'),
        ),
      ).toBe(true);
      const afterTool = JSON.stringify(app.llm.requests[3]!.messages);
      expect(afterTool).toContain(
        'La mesa ya aplicó: Kael usa Empujón contundente. Nárralo; si es otro uso distinto, repite la llamada.',
      );
    } finally {
      app.cleanup();
    }
  });

  test('9. POST /campaigns sin título guarda title vacío', async () => {
    const { app, db } = makeTestApp();
    const response = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ frame: 'witherwild', premise: 'Sin título' }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as CampaignView;
    expect(body.title).toBe('');
    expect(db.getCampaign(body.id)!.title).toBe('');
  });
});
