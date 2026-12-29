import { describe, expect, test } from 'vitest';
import type { CampaignView, Character } from '../src/shared/types.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  makeDraft,
  makeMessage,
  makeTestApp,
} from './servidor-fixture.ts';

const jsonHeaders = (token: string, extra: Record<string, string> = {}) =>
  authHeaders(token, { 'content-type': 'application/json', ...extra });

describe('partidas, personajes y permisos', () => {
  test('crear, unirse, sentar y niveles pendientes', async () => {
    const { app, db } = makeTestApp();
    const campaign = await createCampaign(app);
    expect(campaign.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);

    const list = await app.request('/dh/api/campaigns', {
      headers: authHeaders('tok-ana'),
    });
    const cards = (await list.json()) as { id: string; isOwner: boolean }[];
    expect(cards).toHaveLength(1);
    expect(cards[0]!.id).toBe(campaign.id);
    expect(cards[0]!.isOwner).toBe(true);

    const betoJoin = await app.request('/dh/api/join', {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ code: campaign.code.toLowerCase() }),
    });
    expect(betoJoin.status).toBe(200);
    const joined = (await betoJoin.json()) as CampaignView;
    expect(joined.members).toHaveLength(2);
    expect(joined.members.some((member) => member.userId === '7')).toBe(true);

    const wrongCode = await app.request('/dh/api/join', {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ code: 'ZZZZZZ' }),
    });
    expect(wrongCode.status).toBe(404);

    const anaChar = await createCharacter(app, 'tok-ana', 'Kael');
    const betoChar = await createCharacter(app, 'tok-beto', 'Nima');

    const seat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: anaChar.id }),
    });
    expect(seat.status).toBe(200);
    const seated = (await seat.json()) as CampaignView;
    expect(seated.characters.map((entry) => entry.character.name)).toEqual(['Kael']);

    const seatBeto = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: betoChar.id }),
    });
    expect(seatBeto.status).toBe(200);

    // El personaje no se puede sentar en otra partida viva.
    const second = await createCampaign(app, 'tok-beto', 'Segunda');
    const blockedMove = await app.request(`/dh/api/campaigns/${second.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: betoChar.id }),
    });
    expect(blockedMove.status).toBe(409);
    expect(await blockedMove.json()).toEqual({
      error: 'Nima está jugando en «Partida de prueba».',
    });
    const firstView = (await (
      await app.request(`/dh/api/campaigns/${campaign.id}`, {
        headers: authHeaders('tok-ana'),
      })
    ).json()) as CampaignView;
    expect(firstView.characters.some((entry) => entry.character.id === betoChar.id)).toBe(true);
    const stored = db.getCharacter(betoChar.id)!;
    expect(stored.campaignId).toBe(campaign.id);

    // Uno de nivel menor que llega a una partida con alguien de nivel mayor.
    const high = await createCharacter(app, 'tok-beto', 'Alto');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: high.id }),
    });
    const highStored = db.getCharacter(high.id)!;
    highStored.level = 4;
    db.saveCharacter(highStored);
    const low = await createCharacter(app, 'tok-ana', 'Lía');
    const seatLow = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: low.id }),
    });
    expect(seatLow.status).toBe(200);
    const lowStored = db.getCharacter(low.id)!;
    expect(lowStored.levelsPending).toBe(3);
  });

  test('permisos entre dos usuarios: lo ajeno es 404 y lo del dueño es 403', async () => {
    const { app } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'De Ana');
    const anaChar = await createCharacter(app, 'tok-ana', 'Kael');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: anaChar.id }),
    });

    const betoCards = await app.request('/dh/api/campaigns', {
      headers: authHeaders('tok-beto'),
    });
    expect(await betoCards.json()).toEqual([]);
    const betoChars = await app.request('/dh/api/characters', {
      headers: authHeaders('tok-beto'),
    });
    expect(await betoChars.json()).toEqual([]);

    const notMemberRequests = [
      app.request(`/dh/api/campaigns/${campaign.id}`, {
        headers: authHeaders('tok-beto'),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
        headers: authHeaders('tok-beto'),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}/events`, {
        headers: authHeaders('tok-beto'),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-beto'),
        body: JSON.stringify({ title: 'Robada' }),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-beto'),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: jsonHeaders('tok-beto'),
        body: JSON.stringify({ characterId: anaChar.id }),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
        method: 'POST',
        headers: authHeaders('tok-beto'),
      }),
      app.request(`/dh/api/characters/${anaChar.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-beto'),
        body: JSON.stringify({ name: 'Mío ahora' }),
      }),
      app.request(`/dh/api/characters/${anaChar.id}/level`, {
        method: 'POST',
        headers: jsonHeaders('tok-beto'),
        body: JSON.stringify({}),
      }),
    ];
    for (const response of await Promise.all(notMemberRequests)) {
      expect(response.status).toBe(404);
    }

    await app.request('/dh/api/join', {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    const nonOwnerPatch = await app.request(`/dh/api/campaigns/${campaign.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ title: 'Casi' }),
    });
    expect(nonOwnerPatch.status).toBe(403);
    const nonOwnerDelete = await app.request(`/dh/api/campaigns/${campaign.id}`, {
      method: 'DELETE',
      headers: authHeaders('tok-beto'),
    });
    expect(nonOwnerDelete.status).toBe(403);

    const betoChar = await createCharacter(app, 'tok-beto', 'Nima');
    const seatOther = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: anaChar.id }),
    });
    expect(seatOther.status).toBe(404);
    const seatOwn = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-beto'),
      body: JSON.stringify({ characterId: betoChar.id }),
    });
    expect(seatOwn.status).toBe(200);
  });

  test('cambiar, ocultar y listar partidas y personajes', async () => {
    const { app, db } = makeTestApp();
    const campaign = await createCampaign(app);
    const char = await createCharacter(app, 'tok-ana', 'Kael');

    const patch = await app.request(`/dh/api/campaigns/${campaign.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ title: '  Nuevo título  ', avoid: '  nada  ' }),
    });
    expect(patch.status).toBe(200);
    const patched = (await patch.json()) as CampaignView;
    expect(patched.title).toBe('Nuevo título');
    expect(patched.avoid).toBe('nada');

    const charPatch = await app.request(`/dh/api/characters/${char.id}`, {
      method: 'PATCH',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({
        name: '  Kael renacido ',
        look: '  Alto  ',
        portrait: '/assets/retrato.webp',
        notes: '  Nota privada  ',
      }),
    });
    expect(charPatch.status).toBe(200);
    const charBody = (await charPatch.json()) as {
      id: string;
      character: Character;
    };
    expect(charBody.id).toBe(char.id);
    expect(charBody.character.name).toBe('Kael renacido');
    expect(charBody.character.look).toBe('Alto');
    expect(charBody.character.story.notes).toBe('Nota privada');

    const listChars = await app.request('/dh/api/characters', {
      headers: authHeaders('tok-ana'),
    });
    const chars = (await listChars.json()) as { character: Character; sheet: unknown; id: string }[];
    expect(chars).toHaveLength(1);
    expect(chars[0]!.character.id).toBe(char.id);
    expect(chars[0]!.sheet).toBeTruthy();
    expect(chars[0]!.id).toBe(char.id);

    const del = await app.request(`/dh/api/campaigns/${campaign.id}`, {
      method: 'DELETE',
      headers: authHeaders('tok-ana'),
    });
    expect(del.status).toBe(200);
    const cards = (await (
      await app.request('/dh/api/campaigns', { headers: authHeaders('tok-ana') })
    ).json()) as unknown[];
    expect(cards).toHaveLength(0);
    expect(db.getCampaign(campaign.id)).toBeNull();
  });

  test('subir de nivel valida RuleError como 400 y aplica el nivel', async () => {
    const { app, db } = makeTestApp();
    const char = await createCharacter(app, 'tok-ana', 'Kael');
    const bad = await app.request(`/dh/api/characters/${char.id}/level`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({
        level: 2,
        advances: [],
        cardId: 'x',
        swap: null,
        newExperience: null,
        companionUpgrade: null,
      }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/nivel|avance|personaje|carta|pendiente/i);

    db.tx(() => {
      const stored = db.getCharacter(char.id)!;
      stored.levelsPending = 1;
      db.saveCharacter(stored);
    });
    const record = {
      level: 2,
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
      cardId: content.ix.pack.cards.find(
        (card) =>
          card.level === 1 &&
          content.ix.cls(db.getCharacter(char.id)!.classId)!.domains.includes(card.domain) &&
          !db.getCharacter(char.id)!.cards.some((owned) => owned.id === card.id),
      )!.id,
      swap: null,
      newExperience: { id: '', name: 'Nueva experiencia', value: 2 },
      companionUpgrade: null,
    };
    const leveled = await app.request(`/dh/api/characters/${char.id}/level`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify(record),
    });
    expect(leveled.status).toBe(200);
    const body = (await leveled.json()) as { character: Character };
    expect(body.character.level).toBe(2);
    expect(body.character.levelsPending).toBe(0);
  });

  test('cuerpos inválidos dan 400 en español y resolveDraft recorta', async () => {
    const { app } = makeTestApp();
    const campaign = await createCampaign(app);
    const char = await createCharacter(app, 'tok-ana', 'Válido');
    const invalidCases = [
      app.request('/dh/api/campaigns', {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ frame: 'libre', premise: 'x'.repeat(2001) }),
      }),
      app.request('/dh/api/campaigns', {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: '{esto no es json',
      }),
      app.request('/dh/api/join', {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({}),
      }),
      app.request(`/dh/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({}),
      }),
      app.request('/dh/api/characters', {
        method: 'POST',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ name: 12 }),
      }),
      app.request(`/dh/api/characters/${char.id}`, {
        method: 'PATCH',
        headers: jsonHeaders('tok-ana'),
        body: JSON.stringify({ name: 'x'.repeat(61) }),
      }),
    ];
    for (const response of await Promise.all(invalidCases)) {
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: string };
      expect(body.error).toMatch(/El campo|La petición|El texto|El cuerpo|Indica|demasiado|[áéíóúñ]/);
      expect(body.error).not.toMatch(/Expected|invalid_type/);
    }

    const draft = makeDraft('  Nombre con espacios  ');
    const res = await app.request('/dh/api/characters', {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify(draft),
    });
    expect(res.status).toBe(200);
    const created = (await res.json()) as { character: Character };
    expect(created.character.name).toBe('Nombre con espacios');
  });
});

describe('mensajes, SSE y deshacer', () => {
  test('pagina los mensajes hacia atrás con before', async () => {
    const { app, db, table } = makeTestApp();
    const campaign = await createCampaign(app);
    db.tx(() => {
      for (let seq = 1; seq <= 45; seq += 1) {
        db.insertMessage(campaign.id, makeMessage(campaign.id, seq, `Mensaje ${seq}`));
      }
    });
    const latest = await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    });
    expect(latest.status).toBe(200);
    const page1 = (await latest.json()) as {
      messages: { seq: number; text: string }[];
      hasMore: boolean;
    };
    expect(page1.messages).toHaveLength(40);
    expect(page1.messages[0]!.seq).toBe(6);
    expect(page1.messages[39]!.seq).toBe(45);
    expect(page1.hasMore).toBe(true);

    const older = await app.request(
      `/dh/api/campaigns/${campaign.id}/messages?before=6`,
      { headers: authHeaders('tok-ana') },
    );
    const page2 = (await older.json()) as {
      messages: { seq: number; text: string }[];
      hasMore: boolean;
    };
    expect(page2.messages.map((message) => message.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(page2.hasMore).toBe(false);
    expect(table.pageMessages(campaign.id, 6).messages).toHaveLength(5);

    const badBefore = await app.request(
      `/dh/api/campaigns/${campaign.id}/messages?before=abc`,
      { headers: authHeaders('tok-ana') },
    );
    expect(badBefore.status).toBe(400);
  });

  test('SSE entrega hello con los últimos 40 e id del último, y luego message', async () => {
    const { app, db, live, table } = makeTestApp();
    const campaign = await createCampaign(app);
    db.tx(() => {
      for (let seq = 1; seq <= 45; seq += 1) {
        db.insertMessage(campaign.id, makeMessage(campaign.id, seq, `Mensaje ${seq}`));
      }
    });

    const response = await app.request(`/dh/api/campaigns/${campaign.id}/events`, {
      headers: authHeaders('tok-ana'),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const nextEvent = async (): Promise<{ data: Record<string, unknown>; id?: string }> => {
      for (;;) {
        const cut = buffer.indexOf('\n\n');
        if (cut >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const lines = block.split('\n');
          const dataLines: string[] = [];
          let id: string | undefined;
          for (const line of lines) {
            if (line.startsWith('data: ')) dataLines.push(line.slice(6));
            if (line.startsWith('id: ')) id = line.slice(4);
          }
          if (dataLines.length > 0) {
            return { data: JSON.parse(dataLines.join('\n')) as Record<string, unknown>, id };
          }
          continue;
        }
        const chunk = await reader.read();
        if (chunk.done) throw new Error('SSE cerrado antes de tiempo');
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };

    const hello = await nextEvent();
    expect(hello.data.type).toBe('hello');
    expect(hello.id).toBe('45');
    const helloMessages = hello.data.messages as { seq: number }[];
    expect(helloMessages).toHaveLength(40);
    expect(helloMessages[0]!.seq).toBe(6);
    expect(hello.data.hasMore).toBe(true);

    table.updateTable(campaign.id, (g) => {
      g.c.fear = 2;
      g.out.push({
        kind: 'gm',
        userId: null,
        characterId: null,
        text: 'Llega el mensaje en vivo',
        data: null,
      });
    });

    const patchEvent = await nextEvent();
    expect(patchEvent.data.type).toBe('patch');
    expect((patchEvent.data.set as Partial<CampaignView>).fear).toBe(2);

    const messageEvent = await nextEvent();
    expect(messageEvent.data.type).toBe('message');
    expect(messageEvent.id).toBe('46');
    expect((messageEvent.data.message as { text: string }).text).toBe('Llega el mensaje en vivo');

    await reader.cancel();
    live.close();
  });

  test('deshacer restaura partida, personajes y mensajes', async () => {
    const { app, db, table, live } = makeTestApp();
    const campaign = await createCampaign(app);
    const char = await createCharacter(app, 'tok-ana', 'Kael');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: jsonHeaders('tok-ana'),
      body: JSON.stringify({ characterId: char.id }),
    });

    const nothing = await app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(nothing.status).toBe(202);

    table.snapshot(campaign.id, 'input');
    table.updateTable(campaign.id, (g) => {
      g.c.title = 'Título cambiado';
      g.c.fear = 5;
      const pc = g.pcs.get(char.id)!;
      pc.marks.hp = 2;
      g.out.push({
        kind: 'player',
        userId: '42',
        characterId: char.id,
        text: 'Jugada que se va a deshacer',
        data: null,
      });
    });

    const before = await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    });
    expect(((await before.json()) as { messages: unknown[] }).messages).toHaveLength(1);

    const undo = await app.request(`/dh/api/campaigns/${campaign.id}/undo`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(undo.status).toBe(202);
    const undoBody = (await undo.json()) as { ok: boolean; view: CampaignView; id: string };
    expect(undoBody.ok).toBe(true);
    expect(undoBody.view.title).toBe('Partida de prueba');
    expect(undoBody.view.fear).toBe(0);
    expect(undoBody.id).toBe(campaign.id);

    const restored = db.getCampaign(campaign.id)!;
    expect(restored.title).toBe('Partida de prueba');
    expect(restored.fear).toBe(0);
    expect(db.getCharacter(char.id)!.marks.hp).toBe(0);
    const after = await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    });
    expect(((await after.json()) as { messages: unknown[] }).messages).toHaveLength(0);
    live.close();
  });

  test('ninguna respuesta ni aviso SSE filtra secretos ni la clave', async () => {
    const { app, db, live, table } = makeTestApp();
    const campaign = await createCampaign(app);
    const secret = 'SECRETO_DEL_DJ_NO_SALIR';
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.secret = { plan: secret, summary: `${secret}_RESUMEN`, summaryUpTo: 0 };
      doc.journal.push({
        id: 'j-secret',
        kind: 'fact',
        title: `${secret}_TITULO`,
        text: `${secret}_TEXTO`,
        state: '',
        knownBy: '',
        secret: true,
        portrait: null,
        updatedAt: new Date().toISOString(),
      });
      doc.countdowns.push({
        id: 'cd-secret',
        name: `${secret}_CUENTA`,
        now: 1,
        start: 2,
        kind: 'manual',
        loop: false,
        effect: `${secret}_EFECTO`,
        secret: true,
      });
      doc.scene.adversaries.push({
        id: 'adv-1',
        defId: content.ix.pack.adversaries[0]!.id,
        name: 'Bandido',
        hp: 3,
        hpMax: 7,
        stress: 0,
        stressMax: 2,
        difficulty: 12,
        range: 'melee',
        engaged: [],
        conditions: [],
        effects: [],
        used: {},
        tokens: {},
        defeated: false,
        known: false,
        fate: null,
        portrait: null,
      });
      db.saveCampaign(doc);
    });

    const responses = await Promise.all([
      app.request('/dh/api/campaigns', { headers: authHeaders('tok-ana') }),
      app.request(`/dh/api/campaigns/${campaign.id}`, { headers: authHeaders('tok-ana') }),
      app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
        headers: authHeaders('tok-ana'),
      }),
    ]);
    for (const response of responses) {
      const text = await response.text();
      expect(response.status).toBe(200);
      expect(text).not.toContain(secret);
      expect(text).not.toContain('CLAVE_SECRETA_NO_SALIR');
      expect(text).not.toContain('"hpMax"');
      expect(text).not.toContain('"difficulty":12');
    }

    const response = await app.request(`/dh/api/campaigns/${campaign.id}/events`, {
      headers: authHeaders('tok-ana'),
    });
    const reader = response.body!.getReader();
    const first = await reader.read();
    const chunk = new TextDecoder().decode(first.value);
    expect(chunk).toContain('"type":"hello"');
    expect(chunk).not.toContain(secret);
    expect(chunk).not.toContain('CLAVE_SECRETA_NO_SALIR');
    expect(chunk).not.toContain('"hpMax"');
    await reader.cancel();

    const published: string[] = [];
    const unsubscribe = live.subscribe(campaign.id, '42', (event) => {
      published.push(JSON.stringify(event));
    });
    table.publishView(campaign.id);
    await new Promise((resolve) => setTimeout(resolve, 60));
    unsubscribe();
    expect(published.join('\n')).not.toContain(secret);
    expect(published.join('\n')).not.toContain('"hpMax"');
    live.close();
  });
});
