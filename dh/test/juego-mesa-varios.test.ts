import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView, Message } from '../src/shared/types.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  makeTestApp,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';

const apps: JuegoApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.cleanup();
});

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });

function call(name: string, args: Record<string, unknown>) {
  return { calls: [{ name, arguments: JSON.stringify(args) }] };
}

const plan = () =>
  call('entregar_plan', {
    titulo: 'Mesa de varios',
    gancho: 'Secreto',
    mundo: 'Un lugar.',
    situacion: 'Algo pasa.',
    frentes: ['Un frente'],
    secretos: ['Un secreto'],
    pnj: ['Alguien'],
    lugares: ['Un sitio'],
    escena_inicial: 'Empieza.',
    tono: 'Aventura',
  });

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function view(app: JuegoApp, id: string, token = 'tok-ana'): Promise<CampaignView> {
  const res = await app.app.request(`/dh/api/campaigns/${id}`, {
    headers: authHeaders(token),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as CampaignView;
}

async function messages(app: JuegoApp, id: string): Promise<Message[]> {
  const res = await app.app.request(`/dh/api/campaigns/${id}/messages`, {
    headers: authHeaders('tok-ana'),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { messages: Message[] }).messages;
}

async function waitIdle(app: JuegoApp, id: string): Promise<CampaignView> {
  let current!: CampaignView;
  await waitFor(async () => {
    current = await view(app, id);
    return current.turn.status === 'idle' && current.status === 'playing';
  });
  return current;
}

async function deleteMember(app: JuegoApp, id: string, userId: string, token: string) {
  return app.app.request(`/dh/api/campaigns/${id}/members/${userId}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

describe('mesa de varios', () => {
  test('1. say nombra al personaje en el turno y al cancelar una tirada, sin cambiar el mensaje guardado', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Respuesta a Mira.' },
        call('pedir_tirada', {
          personajes: 'Mira',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Abrir la puerta',
          tipo: 'accion',
        }),
        { text: 'Mira se detiene.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Voces');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    const said = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Empujo la puerta.',
      aside: false,
    });
    expect(said.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Mira: Empujo la puerta.',
    );
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'player' && message.text === 'Empujo la puerta.',
      ),
    ).toBe(true);

    const ask = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Fuerzo la cerradura.',
      aside: false,
    });
    expect(ask.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const cancel = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Mejor corro.',
      aside: false,
    });
    expect(cancel.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Mira, en vez de tirar: Mejor corro.',
    );
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'player' && message.text === 'Mejor corro.',
      ),
    ).toBe(true);
  });

  test('2. salir y sacar libera el personaje, limpia esperas y descansos, cierra conexiones y sigue el turno si era su espera', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Lenta.', delay: 150 },
        call('pedir_tirada', {
          personajes: 'Mira',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Cruzar',
          tipo: 'accion',
        }),
        { text: 'Mira se fue.' },
      ],
    });
    apps.push(app);
    app.game.users.set('tok-carla', {
      id: '99',
      username: 'Carla',
      avatar: null,
      isAdmin: false,
    });
    const campaign = await createCampaign(app.app, 'tok-ana', 'Salidas');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    await post(app, '/join', 'tok-carla', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    const nima = await createCharacter(app.app, 'tok-carla', 'Nima');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-carla', { characterId: nima.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    const forbidden = await deleteMember(app, campaign.id, '99', 'tok-beto');
    expect(forbidden.status).toBe(403);
    const ownerLeaves = await deleteMember(app, campaign.id, '42', 'tok-ana');
    expect(ownerLeaves.status).toBe(409);
    expect(await ownerLeaves.json()).toEqual({
      error: 'Quien creó la partida no puede salirse; puede borrarla.',
    });

    const busySay = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Espera.',
      aside: false,
    });
    expect(busySay.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');
    const busyRemove = await deleteMember(app, campaign.id, '7', 'tok-ana');
    expect(busyRemove.status).toBe(409);
    expect(await busyRemove.json()).toEqual({
      error: 'El DJ está narrando; espera un momento.',
    });
    await waitIdle(app, campaign.id);

    const ask = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Pide a Mira.',
      aside: false,
    });
    expect(ask.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      const pending = doc.turn.pending!;
      doc.turn.queue.push({ ...pending, id: 'espera-extra-mira' });
      const def = content.ix.pack.adversaries[0]!;
      doc.scene.adversaries.push({
        id: 'adv-prueba',
        defId: def.id,
        name: def.name,
        hp: 5,
        hpMax: 5,
        stress: 0,
        stressMax: 2,
        difficulty: 10,
        range: 'melee',
        engaged: [kael.id, mira.id],
        conditions: [],
        effects: [],
        used: {},
        tokens: {},
        defeated: false,
        known: false,
        fate: null,
        portrait: null,
      });
      app.db.saveCampaign(doc);
    });

    let betoClosed = false;
    app.live.subscribe(campaign.id, '7', () => undefined, () => {
      betoClosed = true;
    });
    const removed = await deleteMember(app, campaign.id, '7', 'tok-ana');
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ ok: true });
    await waitIdle(app, campaign.id);
    expect(betoClosed).toBe(true);
    const afterRemove = await view(app, campaign.id);
    expect(afterRemove.members.map((entry) => entry.userId).sort()).toEqual(['42', '99']);
    expect(afterRemove.characters.some((entry) => entry.character.id === mira.id)).toBe(false);
    expect(app.db.getCharacter(mira.id)!.campaignId).toBeNull();
    expect(app.db.isMember(campaign.id, '7')).toBe(false);
    expect(afterRemove.scene.adversaries[0]!.engaged).not.toContain(mira.id);
    expect(afterRemove.scene.adversaries[0]!.engaged).toContain(kael.id);
    const stored = app.db.getCampaign(campaign.id)!;
    expect(stored.turn.pending).toBeNull();
    expect(stored.turn.queue).toHaveLength(0);
    const afterMessages = await messages(app, campaign.id);
    expect(
      afterMessages.some(
        (message) => message.kind === 'event' && message.text === 'Mira se va de la historia.',
      ),
    ).toBe(true);
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Mira se va de la escena.',
    );
    expect(
      afterMessages.some(
        (message) => message.kind === 'gm' && message.text.includes('Mira se fue'),
      ),
    ).toBe(true);

    const rest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', { rest: 'short' });
    expect(rest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    let carlaClosed = false;
    app.live.subscribe(campaign.id, '99', () => undefined, () => {
      carlaClosed = true;
    });
    const requestsBeforeLeave = app.llm.requests.length;
    const selfLeave = await deleteMember(app, campaign.id, '99', 'tok-carla');
    expect(selfLeave.status).toBe(200);
    expect(await selfLeave.json()).toEqual({ ok: true });
    expect(carlaClosed).toBe(true);
    expect(app.llm.requests.length).toBe(requestsBeforeLeave);
    const afterSelfLeave = await view(app, campaign.id);
    expect(afterSelfLeave.members.map((entry) => entry.userId)).toEqual(['42']);
    expect(app.db.getCharacter(nima.id)!.campaignId).toBeNull();
    const restPending = app.db.getCampaign(campaign.id)!.turn.pending;
    expect(restPending?.type).toBe('rest');
    if (restPending?.type === 'rest') {
      expect(Object.keys(restPending.choices)).toEqual([kael.id]);
    }
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'event' && message.text === 'Nima se va de la historia.',
      ),
    ).toBe(true);
  });

  test('3. seat a media partida y salidas anotan sucesos sin despertar al DJ y el DJ los lee después', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Sigo después.' }],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Llegadas');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    const requestsBefore = app.llm.requests.length;

    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    const joinSeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', {
      characterId: mira.id,
    });
    expect(joinSeat.status).toBe(200);
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'event' && message.text === 'Mira se une a la historia.',
      ),
    ).toBe(true);

    const nima = await createCharacter(app.app, 'tok-ana', 'Nima');
    const swapSeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: nima.id,
    });
    expect(swapSeat.status).toBe(200);
    expect(
      (await messages(app, campaign.id)).some(
        (message) =>
          message.kind === 'event' &&
          message.text === 'Kael sale de la historia; llega Nima.',
      ),
    ).toBe(true);
    expect(app.db.getCharacter(kael.id)!.campaignId).toBeNull();
    expect(app.db.getCharacter(nima.id)!.campaignId).toBe(campaign.id);

    const leave = await deleteMember(app, campaign.id, '7', 'tok-beto');
    expect(leave.status).toBe(200);
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'event' && message.text === 'Mira se va de la historia.',
      ),
    ).toBe(true);
    expect(app.llm.requests.length).toBe(requestsBefore);

    const said = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: '¿Qué ha pasado?',
      aside: false,
    });
    expect(said.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(app.llm.requests.length).toBeGreaterThan(requestsBefore);
    const lastRequest = JSON.stringify(app.llm.requests.at(-1)?.messages ?? []);
    expect(lastRequest).toContain('Mira se une a la historia');
    expect(lastRequest).toContain('Kael sale de la historia; llega Nima');
    expect(lastRequest).toContain('Mira se va de la historia');
  });

  test('4. join rechaza al séptimo con 409 pero deja entrar a quien ya era miembro', async () => {
    const { app, game, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'Llena');
      for (let index = 1; index <= 5; index += 1) {
        const token = `tok-u${index}`;
        game.users.set(token, {
          id: `u${index}`,
          username: `U${index}`,
          avatar: null,
          isAdmin: false,
        });
        const response = await app.request('/dh/api/join', {
          method: 'POST',
          headers: json(token),
          body: JSON.stringify({ code: campaign.code }),
        });
        expect(response.status).toBe(200);
      }
      game.users.set('tok-u6', {
        id: 'u6',
        username: 'U6',
        avatar: null,
        isAdmin: false,
      });
      const full = await app.request('/dh/api/join', {
        method: 'POST',
        headers: json('tok-u6'),
        body: JSON.stringify({ code: campaign.code }),
      });
      expect(full.status).toBe(409);
      expect(await full.json()).toEqual({ error: 'La mesa está llena (6 personas).' });

      const existing = await app.request('/dh/api/join', {
        method: 'POST',
        headers: json('tok-u2'),
        body: JSON.stringify({ code: campaign.code }),
      });
      expect(existing.status).toBe(200);
      const owner = await app.request('/dh/api/join', {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ code: campaign.code }),
      });
      expect(owner.status).toBe(200);
      const viewRes = await app.request(`/dh/api/campaigns/${campaign.id}`, {
        headers: authHeaders('tok-ana'),
      });
      expect(((await viewRes.json()) as CampaignView).members).toHaveLength(6);
    } finally {
      live.close();
    }
  });

  test('6. DELETE de miembro usa leave y termina el descanso si era la última elección pendiente', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Descanso narrado.' }],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Descanso');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    const rest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', { rest: 'short' });
    expect(rest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const moves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [{ move: 'prepare' }],
    });
    expect(moves.status).toBe(202);

    const removed = await deleteMember(app, campaign.id, '7', 'tok-ana');
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ ok: true });
    await waitIdle(app, campaign.id);
    const stored = app.db.getCampaign(campaign.id)!;
    expect(stored.turn.pending).toBeNull();
    expect(stored.turn.queue).toHaveLength(0);
    expect(app.db.getCharacter(mira.id)!.campaignId).toBeNull();
    expect(app.db.isMember(campaign.id, '7')).toBe(false);
    const list = await messages(app, campaign.id);
    expect(
      list.some(
        (message) => message.kind === 'event' && message.text === 'Mira se va de la historia.',
      ),
    ).toBe(true);
    expect(
      list.some((message) => message.kind === 'gm' && message.text.includes('Descanso narrado')),
    ).toBe(true);
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Descanso corto terminado',
    );
  });

  test('7. cambiar de personaje usa leave, rechaza muertos o retirados y espera a que el DJ termine', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Lenta.', delay: 150 },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Probar',
          tipo: 'accion',
        }),
        { text: 'Kael se fue.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Cambios');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-ana', 'Nima');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    const busySay = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Espera.',
      aside: false,
    });
    expect(busySay.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');
    const busySeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: nima.id,
    });
    expect(busySeat.status).toBe(409);
    expect(await busySeat.json()).toEqual({
      error: 'El DJ está narrando; espera un momento.',
    });
    await waitIdle(app, campaign.id);
    expect(app.db.getCharacter(kael.id)!.campaignId).toBe(campaign.id);

    const dead = await createCharacter(app.app, 'tok-ana', 'Muerto');
    app.db.tx(() => {
      const stored = app.db.getCharacter(dead.id)!;
      stored.status = 'dead';
      app.db.saveCharacter(stored);
    });
    const deadSeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: dead.id,
    });
    expect(deadSeat.status).toBe(409);
    expect(await deadSeat.json()).toEqual({ error: 'Muerto ya terminó su historia.' });
    app.db.tx(() => {
      const stored = app.db.getCharacter(dead.id)!;
      stored.status = 'retired';
      app.db.saveCharacter(stored);
    });
    const retiredSeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: dead.id,
    });
    expect(retiredSeat.status).toBe(409);
    expect(await retiredSeat.json()).toEqual({ error: 'Muerto ya terminó su historia.' });

    const ask = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Pide una tirada.',
      aside: false,
    });
    expect(ask.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const swap = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: nima.id,
    });
    expect(swap.status).toBe(200);
    await waitIdle(app, campaign.id);
    const after = await view(app, campaign.id);
    expect(after.characters.map((entry) => entry.character.id)).toEqual([nima.id]);
    expect(app.db.getCharacter(kael.id)!.campaignId).toBeNull();
    expect(app.db.getCharacter(nima.id)!.campaignId).toBe(campaign.id);
    const list = await messages(app, campaign.id);
    expect(
      list.some(
        (message) =>
          message.kind === 'event' &&
          message.text === 'Kael sale de la historia; llega Nima.',
      ),
    ).toBe(true);
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Kael se va de la escena.',
    );
    expect(
      list.some((message) => message.kind === 'gm' && message.text.includes('Kael se fue')),
    ).toBe(true);
    const stored = app.db.getCampaign(campaign.id)!;
    expect(stored.turn.pending).toBeNull();
    expect(stored.turn.queue).toHaveLength(0);
  });

  test('8. seat rechaza un personaje que está en otra partida no borrada', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const origin = await createCampaign(app, 'tok-ana', 'La costa hundida');
      const other = await createCampaign(app, 'tok-ana', 'Otra');
      const kael = await createCharacter(app, 'tok-ana', 'Kael');
      const seat = await app.request(`/dh/api/campaigns/${origin.id}/seat`, {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ characterId: kael.id }),
      });
      expect(seat.status).toBe(200);
      const blocked = await app.request(`/dh/api/campaigns/${other.id}/seat`, {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ characterId: kael.id }),
      });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: 'Kael está jugando en «La costa hundida».',
      });
      expect(db.getCharacter(kael.id)!.campaignId).toBe(origin.id);
      const viewRes = await app.request(`/dh/api/campaigns/${origin.id}`, {
        headers: authHeaders('tok-ana'),
      });
      const originView = (await viewRes.json()) as CampaignView;
      expect(originView.characters.some((entry) => entry.character.id === kael.id)).toBe(true);
    } finally {
      live.close();
    }
  });

  test('9. borrar partida libera personajes sin tocar su estado, corta conexiones y seat acepta referencias muertas', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'Borrable');
      await app.request('/dh/api/join', {
        method: 'POST',
        headers: json('tok-beto'),
        body: JSON.stringify({ code: campaign.code }),
      });
      const kael = await createCharacter(app, 'tok-ana', 'Kael');
      const mira = await createCharacter(app, 'tok-beto', 'Mira');
      for (const [token, characterId] of [
        ['tok-ana', kael.id],
        ['tok-beto', mira.id],
      ] as const) {
        const seated = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
          method: 'POST',
          headers: json(token),
          body: JSON.stringify({ characterId }),
        });
        expect(seated.status).toBe(200);
      }
      db.tx(() => {
        const k = db.getCharacter(kael.id)!;
        k.marks.hp = 2;
        k.hope = 1;
        k.status = 'down';
        db.saveCharacter(k);
        const m = db.getCharacter(mira.id)!;
        m.marks.stress = 1;
        db.saveCharacter(m);
      });
      let anaClosed = false;
      let betoClosed = false;
      live.subscribe(campaign.id, '42', () => undefined, () => {
        anaClosed = true;
      });
      live.subscribe(campaign.id, '7', () => undefined, () => {
        betoClosed = true;
      });
      const deleted = await app.request(`/dh/api/campaigns/${campaign.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(deleted.status).toBe(200);
      expect(await deleted.json()).toEqual({ ok: true });
      expect(anaClosed).toBe(true);
      expect(betoClosed).toBe(true);
      expect(db.getCampaign(campaign.id)).toBeNull();
      const freedKael = db.getCharacter(kael.id)!;
      expect(freedKael.campaignId).toBeNull();
      expect(freedKael.marks.hp).toBe(2);
      expect(freedKael.hope).toBe(1);
      expect(freedKael.status).toBe('down');
      const freedMira = db.getCharacter(mira.id)!;
      expect(freedMira.campaignId).toBeNull();
      expect(freedMira.marks.stress).toBe(1);

      const target = await createCampaign(app, 'tok-ana', 'Nueva');
      db.tx(() => {
        const staleKael = db.getCharacter(kael.id)!;
        staleKael.campaignId = campaign.id;
        db.saveCharacter(staleKael);
      });
      const seatDeleted = await app.request(`/dh/api/campaigns/${target.id}/seat`, {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ characterId: kael.id }),
      });
      expect(seatDeleted.status).toBe(200);

      const targetBeto = await createCampaign(app, 'tok-beto', 'Otra');
      db.raw.exec('PRAGMA foreign_keys = OFF;');
      try {
        db.tx(() => {
          const staleMira = db.getCharacter(mira.id)!;
          staleMira.campaignId = 'no-existe';
          db.saveCharacter(staleMira);
        });
      } finally {
        db.raw.exec('PRAGMA foreign_keys = ON;');
      }
      const seatMissing = await app.request(`/dh/api/campaigns/${targetBeto.id}/seat`, {
        method: 'POST',
        headers: json('tok-beto'),
        body: JSON.stringify({ characterId: mira.id }),
      });
      expect(seatMissing.status).toBe(200);
    } finally {
      live.close();
    }
  });

  test('10. restore limpia esperas, descansos y engaged de personajes que ya no están en la partida', async () => {
    const { app, db, table, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'Deshacer');
      await app.request('/dh/api/join', {
        method: 'POST',
        headers: json('tok-beto'),
        body: JSON.stringify({ code: campaign.code }),
      });
      const kael = await createCharacter(app, 'tok-ana', 'Kael');
      const mira = await createCharacter(app, 'tok-beto', 'Mira');
      for (const [token, characterId] of [
        ['tok-ana', kael.id],
        ['tok-beto', mira.id],
      ] as const) {
        const seated = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
          method: 'POST',
          headers: json(token),
          body: JSON.stringify({ characterId }),
        });
        expect(seated.status).toBe(200);
      }
      table.updateTable(campaign.id, (g) => {
        g.c.title = 'Antes';
        g.c.turn.status = 'waiting';
        g.c.turn.pending = {
          type: 'roll',
          id: 'r-mira',
          characterId: mira.id,
          kind: 'action',
          trait: 'agility',
          difficulty: 10,
          why: 'Prueba',
          adv: [],
          dis: [],
          mods: [],
          weaponId: null,
          action: null,
          scale: 1,
          targets: [],
          suggested: [],
          helpers: [],
          stakes: null,
          threat: null,
          callId: null,
        };
        g.c.turn.queue = [
          {
            type: 'rest',
            id: 'rest-1',
            rest: 'short',
            choices: {
              [kael.id]: [{ move: 'wounds', targetId: mira.id }],
              [mira.id]: null,
            },
            callId: null,
          },
        ];
        const def = content.ix.pack.adversaries[0]!;
        g.c.scene.adversaries.push({
          id: 'adv-1',
          defId: def.id,
          name: def.name,
          hp: 5,
          hpMax: 5,
          stress: 0,
          stressMax: 2,
          difficulty: 10,
          range: 'melee',
          engaged: [kael.id, mira.id],
          conditions: [],
          effects: [],
          used: {},
          tokens: {},
          defeated: false,
          known: false,
          fate: null,
          portrait: null,
        });
      });
      db.tx(() => {
        db.saveTurn(campaign.id, {
          messages: [],
          queue: [],
          waiting: 'c1',
          notes: [],
          rounds: 0,
          nudged: false,
          input: 'espera',
          upTo: 0,
        });
      });
      table.snapshot(campaign.id, 'input');
      table.updateTable(campaign.id, (g) => {
        g.c.members = g.c.members.filter((member) => member.userId !== '7');
      });
      db.tx(() => {
        const stored = db.getCharacter(mira.id)!;
        stored.campaignId = null;
        stored.updatedAt = 'now2';
        db.saveCharacter(stored);
      });

      const restored = table.restore(campaign.id, 'input');
      expect(restored).not.toBeNull();
      const view = restored!.view;
      expect(view.title).toBe('Antes');
      expect(view.members.map((member) => member.userId)).toEqual(['42']);
      expect(view.characters.some((entry) => entry.character.id === mira.id)).toBe(false);
      expect(view.turn.pending).toBeNull();
      expect(view.turn.queue).toEqual([]);
      expect(view.turn.status).toBe('idle');
      expect(db.getTurn(campaign.id)).toBeNull();
      expect(view.scene.adversaries[0]!.engaged).not.toContain(mira.id);
      expect(view.scene.adversaries[0]!.engaged).toContain(kael.id);
    } finally {
      live.close();
    }
  });

  test('11. DELETE de personaje es propio y libre, bloquea en partida viva y borra de verdad', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'La costa hundida');
      const kael = await createCharacter(app, 'tok-ana', 'Kael');
      const seat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ characterId: kael.id }),
      });
      expect(seat.status).toBe(200);
      const blocked = await app.request(`/dh/api/characters/${kael.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: 'Kael está jugando en «La costa hundida». Déjala primero.',
      });
      expect(db.getCharacter(kael.id)).not.toBeNull();
      const foreign = await app.request(`/dh/api/characters/${kael.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-beto'),
      });
      expect(foreign.status).toBe(404);
      const delCampaign = await app.request(`/dh/api/campaigns/${campaign.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(delCampaign.status).toBe(200);
      const deleted = await app.request(`/dh/api/characters/${kael.id}`, {
        method: 'DELETE',
        headers: authHeaders('tok-ana'),
      });
      expect(deleted.status).toBe(200);
      expect(await deleted.json()).toEqual({ ok: true });
      expect(db.getCharacter(kael.id)).toBeNull();
      const list = await app.request('/dh/api/characters', {
        headers: authHeaders('tok-ana'),
      });
      expect(await list.json()).toEqual([]);
    } finally {
      live.close();
    }
  });

  test('5. createCharacterSchema queda después de todas las importaciones', () => {
    const source = readFileSync(
      new URL('../src/server/routes/characters.ts', import.meta.url),
      'utf8',
    );
    const lines = source.split('\n');
    const schemaLine = lines.findIndex((line) => line.includes('const createCharacterSchema'));
    const lastImportLine = lines.reduce(
      (last, line, index) => (/^import\b/.test(line) ? index : last),
      -1,
    );
    expect(schemaLine).toBeGreaterThan(lastImportLine);
    expect(lines.slice(schemaLine).some((line) => /^import\b/.test(line))).toBe(false);
  });
});
