import { describe, expect, test } from 'vitest';
import type { CampaignCard } from '../src/shared/types.ts';
import { authHeaders, createCampaign, createCharacter, makeMessage, makeTestApp } from './servidor-fixture.ts';

const jsonPost = (token: string, body: unknown) => ({
  method: 'POST',
  headers: authHeaders(token, { 'content-type': 'application/json' }),
  body: JSON.stringify(body),
});

describe('GET /dh/api/campaigns', () => {
  test('mesa en juego muestra escena, sesión y última narración del DJ visible', async () => {
    const { app, db } = makeTestApp();
    const { id } = await createCampaign(app, 'tok-ana', 'Crónica');
    const c = db.getCampaign(id)!;
    c.status = 'playing';
    c.session.number = 5;
    c.scene.title = 'Plaza';
    c.scene.place = 'Ciudad';
    c.secret.plan = 'plan secreto';
    c.secret.summary = 'resumen secreto';
    c.turn.error = 'fallo interno';
    db.saveCampaign(c);

    db.insertMessage(id, makeMessage(id, 1, 'narración antigua', 'gm'));
    const last = makeMessage(id, 2, 'El **faro** se apaga.\n\n¿Qué hacen?', 'gm');
    db.insertMessage(id, last);
    db.insertMessage(id, makeMessage(id, 3, 'narración deshecha', 'gm'), true);
    for (let seq = 4; seq <= 44; seq += 1) {
      db.insertMessage(id, makeMessage(id, seq, `turno ${seq}`, 'player'));
    }
    db.insertMessage(id, { ...makeMessage(id, 45, 'aparte oculto', 'gm'), kind: 'aside' });
    await createCampaign(app, 'tok-beto', 'Mesa ajena');

    const r = await app.request('/dh/api/campaigns', { headers: authHeaders('tok-ana') });
    expect(r.status).toBe(200);
    const cards = (await r.json()) as CampaignCard[];
    expect(cards.map((x) => x.id)).toEqual([id]);
    const [card] = cards;
    expect(card.scene.title).toBe('Plaza');
    expect(card.scene.place).toBe('Ciudad');
    expect(card.sessionNumber).toBe(5);
    expect(card.recap).toEqual({ text: 'El faro se apaga.', at: last.at });

    const visible = JSON.stringify(cards);
    for (const texto of ['plan secreto', 'resumen secreto', 'fallo interno', 'aparte oculto', 'Mesa ajena']) {
      expect(visible).not.toContain(texto);
    }
    db.close();
  });

  test('sala nueva sin narración devuelve recap null', async () => {
    const { app, db } = makeTestApp();
    await createCampaign(app, 'tok-ana', 'Sala vacía');

    const r = await app.request('/dh/api/campaigns', { headers: authHeaders('tok-ana') });
    expect(r.status).toBe(200);
    const cards = (await r.json()) as CampaignCard[];
    expect(cards).toHaveLength(1);
    expect(cards[0].recap).toBeNull();
    db.close();
  });

  test('sin narración usa la escena o el último capítulo público', async () => {
    const { app, db } = makeTestApp();
    const { id } = await createCampaign(app);
    const c = db.getCampaign(id)!;
    c.status = 'playing';
    c.secret.summary = 'Solo para el DJ';
    c.scene.text = 'La puerta sigue cerrada.';
    c.chapters = [{ number: 1, title: 'El viaje', summary: 'Llegaron al muelle.', moments: [], closedAt: c.createdAt }];
    for (const text of ['La puerta sigue cerrada.', 'Llegaron al muelle.']) {
      db.saveCampaign(c);
      const response = await app.request('/dh/api/campaigns', { headers: authHeaders('tok-ana') });
      const [card] = (await response.json()) as CampaignCard[];
      expect(card.recap?.text).toBe(text);
      c.scene.text = '';
    }
    db.close();
  });

  test('dos jugadores sentados ven sus personajes con isMe y nivel', async () => {
    const { app, db } = makeTestApp();
    const { id, code } = await createCampaign(app, 'tok-ana', 'Grupo');
    const { id: characterA } = await createCharacter(app, 'tok-ana', 'Kael');
    const seatA = await app.request(`/dh/api/campaigns/${id}/seat`, jsonPost('tok-ana', { characterId: characterA }));
    expect(seatA.status).toBe(200);
    const join = await app.request('/dh/api/join', jsonPost('tok-beto', { code }));
    expect(join.status).toBe(200);
    const { id: characterB } = await createCharacter(app, 'tok-beto', 'Bria');
    const seatB = await app.request(`/dh/api/campaigns/${id}/seat`, jsonPost('tok-beto', { characterId: characterB }));
    expect(seatB.status).toBe(200);

    const verComo = async (token: string) => {
      const r = await app.request('/dh/api/campaigns', { headers: authHeaders(token) });
      expect(r.status).toBe(200);
      return ((await r.json()) as CampaignCard[])[0];
    };
    const comoA = await verComo('tok-ana');
    const comoB = await verComo('tok-beto');

    for (const [card, propio, ajeno] of [
      [comoA, 'Kael', 'Bria'],
      [comoB, 'Bria', 'Kael'],
    ] as const) {
      const porNombre = new Map(card.members.map((m) => [m.characterName, m]));
      expect(porNombre.get(propio)?.isMe).toBe(true);
      expect(porNombre.get(ajeno)?.isMe).toBe(false);
      expect(porNombre.get(propio)?.level).toBe(1);
      expect(porNombre.get(ajeno)?.level).toBe(1);
    }
    db.close();
  });
});
