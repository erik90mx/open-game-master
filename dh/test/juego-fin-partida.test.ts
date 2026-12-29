import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView, CharacterView, Message } from '../src/shared/types.ts';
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
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const app of apps.splice(0)) app.cleanup();
  for (const fn of cleanups.splice(0)) await fn();
});

async function startTts(): Promise<string> {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const audio = Buffer.from('MP3', 'utf8');
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(audio.length) });
      res.end(audio);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return `http://127.0.0.1:${port}`;
}

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function call(name: string, args: Record<string, unknown>) {
  return { calls: [{ name, arguments: JSON.stringify(args) }] };
}

const plan = () =>
  call('entregar_plan', {
    titulo: 'Mesa final',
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

function freshTest() {
  const t = makeTestApp();
  cleanups.push(() => t.live.close());
  return t;
}

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function del(app: JuegoApp, path: string, token: string) {
  return app.app.request(`/dh/api${path}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

async function view(app: JuegoApp, id: string, token = 'tok-ana'): Promise<CampaignView> {
  const res = await app.app.request(`/dh/api/campaigns/${id}`, {
    headers: authHeaders(token),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as CampaignView;
}

async function messages(app: JuegoApp, id: string, token = 'tok-ana'): Promise<Message[]> {
  const res = await app.app.request(`/dh/api/campaigns/${id}/messages`, {
    headers: authHeaders(token),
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

function setStatus(
  db: ReturnType<typeof makeTestApp>['db'],
  id: string,
  status: 'lobby' | 'preparing' | 'playing' | 'finished',
): void {
  db.tx(() => {
    const doc = db.getCampaign(id)!;
    doc.status = status;
    db.saveCampaign(doc);
  });
}

describe('terminar partidas, soltar personajes y copias', () => {
  test('1. terminar: permisos, estados, vista con characters y sin party, jugadas 409 y lectura 200', async () => {
    const ttsUrl = await startTts();
    const app = makeJuegoApp({
      config: { ttsUrl },
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Lenta.', delay: 120 },
        { text: 'No se usa.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Final');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    const notOwner = await post(app, `/campaigns/${campaign.id}/finish`, 'tok-beto');
    expect(notOwner.status).toBe(403);

    const lobby = await createCampaign(app.app, 'tok-ana', 'Sin empezar');
    const lobbyFinish = await post(app, `/campaigns/${lobby.id}/finish`, 'tok-ana');
    expect(lobbyFinish.status).toBe(409);
    expect(await lobbyFinish.json()).toEqual({
      error: 'La partida todavía no empieza; puedes borrarla.',
    });
    const outsider = await post(app, `/campaigns/${lobby.id}/finish`, 'tok-beto');
    expect(outsider.status).toBe(404);
    setStatus(app.db, lobby.id, 'preparing');
    const preparingFinish = await post(app, `/campaigns/${lobby.id}/finish`, 'tok-ana');
    expect(preparingFinish.status).toBe(409);
    expect(await preparingFinish.json()).toEqual({
      error: 'La partida todavía no empieza; puedes borrarla.',
    });

    const busySay = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Espera.',
      aside: false,
    });
    expect(busySay.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');
    const busyFinish = await post(app, `/campaigns/${campaign.id}/finish`, 'tok-ana');
    expect(busyFinish.status).toBe(409);
    expect(await busyFinish.json()).toEqual({
      error: 'El DJ está narrando; espera un momento.',
    });
    await waitIdle(app, campaign.id);

    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      doc.scene.kind = 'combat';
      doc.scene.board = {
        id: 'tablero',
        theme: 'cave',
        ambient: 'dim',
        width: 2,
        height: 2,
        terrain: '....',
        lights: [],
        tokens: [],
        from: {},
      };
      doc.turn.status = 'idle';
      doc.turn.pending = null;
      doc.turn.queue = [];
      doc.turn.suggestions = ['algo'];
      doc.turn.error = 'viejo';
      doc.turn.freeMoves = 2;
      doc.turn.activated = ['adv'];
      doc.turn.spotlight = 'gm';
      app.db.saveCampaign(doc);
    });

    const finished = await post(app, `/campaigns/${campaign.id}/finish`, 'tok-ana');
    expect(finished.status).toBe(200);
    const body = (await finished.json()) as CampaignView;
    expect(body.status).toBe('finished');
    expect('party' in body).toBe(false);
    expect(body.characters.map((entry) => entry.character.id).sort()).toEqual(
      [kael.id, mira.id].sort(),
    );
    expect(body.turn.status).toBe('idle');
    expect(body.turn.pending).toBeNull();
    expect(body.turn.queue).toEqual([]);
    expect(body.turn.suggestions).toEqual([]);
    expect(body.turn.error).toBeNull();
    expect(body.turn.freeMoves).toBe(0);
    expect(body.turn.activated).toEqual([]);
    expect(body.scene.board).toBeNull();
    expect(body.scene.kind).toBe('exploration');

    const stored = app.db.getCampaign(campaign.id)!;
    expect(stored.party).toHaveLength(2);
    expect(stored.party?.every((pc) => pc.campaignId === null)).toBe(true);
    expect(app.db.getCharacter(kael.id)!.campaignId).toBeNull();
    expect(app.db.getCharacter(mira.id)!.campaignId).toBeNull();
    expect(app.db.getTurn(campaign.id)).toBeNull();
    const list = await messages(app, campaign.id);
    expect(
      list.some(
        (message) =>
          message.kind === 'event' &&
          message.text === 'Aquí termina la historia.',
      ),
    ).toBe(true);

    const nima = await createCharacter(app.app, 'tok-ana', 'Nima');
    const finishedSeat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
      characterId: nima.id,
    });
    expect(finishedSeat.status).toBe(409);
    expect(await finishedSeat.json()).toEqual({
      error: 'Esta partida ya terminó. La historia queda para leerla.',
    });
    const finishedUnseat = await del(app, `/campaigns/${campaign.id}/seat`, 'tok-ana');
    expect(finishedUnseat.status).toBe(409);
    expect(await finishedUnseat.json()).toEqual({
      error: 'Esta partida ya terminó. La historia queda para leerla.',
    });
    const finishedAgain = await post(app, `/campaigns/${campaign.id}/finish`, 'tok-ana');
    expect(finishedAgain.status).toBe(409);
    expect(await finishedAgain.json()).toEqual({
      error: 'Esta partida ya terminó. La historia queda para leerla.',
    });

    const playBlocked = [
      ['/say', { text: 'Hola.', aside: false }],
      ['/roll', { experiences: [] }],
    ] as const;
    for (const [path, payload] of playBlocked) {
      const res = await post(app, `/campaigns/${campaign.id}${path}`, 'tok-ana', payload);
      expect(res.status, path).toBe(409);
      expect(await res.json()).toEqual({
        error: 'Esta partida ya terminó. La historia queda para leerla.',
      });
    }
    for (const path of ['/level', '/undo', '/retry', '/continue', '/start']) {
      const res = await post(app, `/campaigns/${campaign.id}${path}`, 'tok-ana');
      expect(res.status, path).toBe(409);
      expect(await res.json()).toEqual({
        error: 'Esta partida ya terminó. La historia queda para leerla.',
      });
    }

    expect((await view(app, campaign.id)).status).toBe('finished');
    expect((await messages(app, campaign.id)).length).toBeGreaterThan(0);
    const gm = list.find((message) => message.kind === 'gm');
    expect(gm).toBeTruthy();
    const voice = await app.app.request(`/dh/api/campaigns/${campaign.id}/voice/${gm!.id}`, {
      headers: authHeaders('tok-ana'),
    });
    expect(voice.status).toBe(200);
    await voice.arrayBuffer();
    const overworld = await app.app.request(`/dh/api/motor/campaigns/${campaign.id}/overworld`, {
      headers: authHeaders('tok-ana'),
    });
    expect(overworld.status).toBe(200);
    const events = await app.app.request(`/dh/api/campaigns/${campaign.id}/events`, {
      headers: authHeaders('tok-ana'),
    });
    expect(events.status).toBe(200);
    const reader = events.body!.getReader();
    const hello = await reader.read();
    expect(new TextDecoder().decode(hello.value)).toContain('"type":"hello"');
    await reader.cancel();
  });

  test('2. jugar después en otra mesa no cambia la terminada y renombrarla no pisa al personaje vivo', async () => {
    const { app, db } = freshTest();
    const ended = await createCampaign(app, 'tok-ana', 'Terminada');
    const kael = await createCharacter(app, 'tok-ana', 'Kael');
    const seat = await app.request(`/dh/api/campaigns/${ended.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(seat.status).toBe(200);
    setStatus(db, ended.id, 'playing');
    db.tx(() => {
      const stored = db.getCharacter(kael.id)!;
      stored.marks.hp = 1;
      db.saveCharacter(stored);
    });
    const finish = await app.request(`/dh/api/campaigns/${ended.id}/finish`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(finish.status).toBe(200);

    const other = await createCampaign(app, 'tok-ana', 'Otra mesa');
    const otherSeat = await app.request(`/dh/api/campaigns/${other.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(otherSeat.status).toBe(200);
    db.tx(() => {
      const stored = db.getCharacter(kael.id)!;
      stored.name = 'Kael vivo';
      stored.level = 4;
      stored.marks.hp = 3;
      db.saveCharacter(stored);
    });

    const endedView = await (await app.request(`/dh/api/campaigns/${ended.id}`, {
      headers: authHeaders('tok-ana'),
    })).json() as CampaignView;
    expect(endedView.characters[0]!.character.name).toBe('Kael');
    expect(endedView.characters[0]!.character.level).toBe(1);
    expect(endedView.characters[0]!.character.marks.hp).toBe(1);
    const cards = await (await app.request('/dh/api/campaigns', {
      headers: authHeaders('tok-ana'),
    })).json() as Array<{ id: string; members: Array<{ characterName: string | null }> }>;
    const card = cards.find((entry) => entry.id === ended.id)!;
    expect(card.members.some((member) => member.characterName === 'Kael')).toBe(true);

    const rename = await app.request(`/dh/api/campaigns/${ended.id}`, {
      method: 'PATCH',
      headers: json('tok-ana'),
      body: JSON.stringify({ title: 'Título final' }),
    });
    expect(rename.status).toBe(200);
    const live = db.getCharacter(kael.id)!;
    expect(live.name).toBe('Kael vivo');
    expect(live.level).toBe(4);
    expect(live.marks.hp).toBe(3);
    expect(live.campaignId).toBe(other.id);
  });

  test('3. un invitado se va de una partida terminada sin tocar a los personajes', async () => {
    const { app, db } = freshTest();
    const campaign = await createCampaign(app, 'tok-ana', 'Final con invitado');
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
      const res = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: json(token),
        body: JSON.stringify({ characterId }),
      });
      expect(res.status).toBe(200);
    }
    setStatus(db, campaign.id, 'playing');
    db.tx(() => {
      const stored = db.getCharacter(mira.id)!;
      stored.marks.hp = 2;
      db.saveCharacter(stored);
    });
    const finish = await app.request(`/dh/api/campaigns/${campaign.id}/finish`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(finish.status).toBe(200);
    const before = (await (await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    })).json() as { messages: Message[] }).messages.length;

    const leave = await app.request(`/dh/api/campaigns/${campaign.id}/members/7`, {
      method: 'DELETE',
      headers: authHeaders('tok-beto'),
    });
    expect(leave.status).toBe(200);
    expect(await leave.json()).toEqual({ ok: true });
    const after = await (await app.request(`/dh/api/campaigns/${campaign.id}`, {
      headers: authHeaders('tok-ana'),
    })).json() as CampaignView;
    expect(after.members.map((member) => member.userId)).toEqual(['42']);
    expect(after.characters.map((entry) => entry.character.id).sort()).toEqual(
      [kael.id, mira.id].sort(),
    );
    const stored = db.getCharacter(mira.id)!;
    expect(stored.campaignId).toBeNull();
    expect(stored.marks.hp).toBe(2);
    expect(db.isMember(campaign.id, '7')).toBe(false);
    const afterMessages = (await (await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    })).json() as { messages: Message[] }).messages;
    expect(afterMessages).toHaveLength(before);
    expect(afterMessages.some((message) => message.text.includes('se va de la historia'))).toBe(false);
  });

  test('4. soltar a solas con tirada pendiente calla la mesa; con un compañero el DJ sigue', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Probar',
          tipo: 'accion',
        }),
        { text: 'Sigue la historia.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Soltar solo');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Fuerzo.',
      aside: false,
    });
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const callsBefore = app.llm.requests.length;
    const released = await del(app, `/campaigns/${campaign.id}/seat`, 'tok-ana');
    expect(released.status).toBe(200);
    const releasedView = (await released.json()) as CampaignView;
    expect(releasedView.characters).toEqual([]);
    expect(releasedView.members.find((member) => member.userId === '42')?.characterId).toBeNull();
    const stored = app.db.getCampaign(campaign.id)!;
    expect(stored.turn.status).toBe('idle');
    expect(stored.turn.pending).toBeNull();
    expect(stored.turn.error).toBeNull();
    expect(app.db.getTurn(campaign.id)).toBeNull();
    expect(app.db.getCharacter(kael.id)!.campaignId).toBeNull();
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'event' && message.text === 'Kael sale de la historia.',
      ),
    ).toBe(true);
    await sleep(40);
    expect(app.llm.requests.length).toBe(callsBefore);

    const app2 = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Probar',
          tipo: 'accion',
        }),
        { text: 'Sigue la historia.' },
      ],
    });
    apps.push(app2);
    const table = await createCampaign(app2.app, 'tok-ana', 'Con compañera');
    await post(app2, '/join', 'tok-beto', { code: table.code });
    const k2 = await createCharacter(app2.app, 'tok-ana', 'Kael');
    const m2 = await createCharacter(app2.app, 'tok-beto', 'Mira');
    await post(app2, `/campaigns/${table.id}/seat`, 'tok-ana', { characterId: k2.id });
    await post(app2, `/campaigns/${table.id}/seat`, 'tok-beto', { characterId: m2.id });
    await post(app2, `/campaigns/${table.id}/start`, 'tok-ana');
    await waitIdle(app2, table.id);
    await post(app2, `/campaigns/${table.id}/say`, 'tok-ana', {
      text: 'Fuerzo.',
      aside: false,
    });
    await waitFor(async () => (await view(app2, table.id)).turn.pending?.type === 'roll');
    const callsBefore2 = app2.llm.requests.length;
    const released2 = await del(app2, `/campaigns/${table.id}/seat`, 'tok-ana');
    expect(released2.status).toBe(200);
    await waitIdle(app2, table.id);
    expect(app2.llm.requests.length).toBeGreaterThan(callsBefore2);
    const after2 = await view(app2, table.id);
    expect(after2.characters.map((entry) => entry.character.id)).toEqual([m2.id]);
    expect(after2.members.find((member) => member.userId === '42')?.characterId).toBeNull();
    const list2 = await messages(app2, table.id);
    expect(list2.some((message) => message.kind === 'gm' && message.text.includes('Sigue la historia'))).toBe(true);
    expect(
      list2.some(
        (message) => message.kind === 'event' && message.text === 'Kael sale de la historia.',
      ),
    ).toBe(true);
  });

  test('5. volver el mismo conserva heridas y otro de nivel 1 recibe los niveles del que salió', async () => {
    const { app, db } = freshTest();
    const campaign = await createCampaign(app, 'tok-ana', 'Relevos');
    const kael = await createCharacter(app, 'tok-ana', 'Kael');
    const seat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(seat.status).toBe(200);
    setStatus(db, campaign.id, 'playing');
    db.tx(() => {
      const stored = db.getCharacter(kael.id)!;
      stored.level = 4;
      stored.hope = 1;
      stored.status = 'down';
      stored.marks.hp = 2;
      stored.levelsPending = 0;
      db.saveCharacter(stored);
    });

    const release = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'DELETE',
      headers: authHeaders('tok-ana'),
    });
    expect(release.status).toBe(200);
    const afterRelease = db.getCampaign(campaign.id)!;
    expect(afterRelease.members[0]!.previous).toEqual({
      characterId: kael.id,
      level: 4,
    });
    expect(db.getCharacter(kael.id)!.campaignId).toBeNull();

    const back = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(back.status).toBe(200);
    const returned = db.getCharacter(kael.id)!;
    expect(returned.campaignId).toBe(campaign.id);
    expect(returned.marks.hp).toBe(2);
    expect(returned.hope).toBe(1);
    expect(returned.status).toBe('down');
    expect(returned.level).toBe(4);

    const releaseAgain = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'DELETE',
      headers: authHeaders('tok-ana'),
    });
    expect(releaseAgain.status).toBe(200);
    const nima = await createCharacter(app, 'tok-ana', 'Nima');
    const next = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: nima.id }),
    });
    expect(next.status).toBe(200);
    const storedNima = db.getCharacter(nima.id)!;
    expect(storedNima.level).toBe(1);
    expect(storedNima.levelsPending).toBe(3);
    expect(storedNima.campaignId).toBe(campaign.id);
  });

  test('6. llegar caído de otra partida entra vivo, sin marcas ni efectos', async () => {
    const { app, db } = freshTest();
    const origin = await createCampaign(app, 'tok-ana', 'Origen');
    const kael = await createCharacter(app, 'tok-ana', 'Kael');
    const seat = await app.request(`/dh/api/campaigns/${origin.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(seat.status).toBe(200);
    db.tx(() => {
      const stored = db.getCharacter(kael.id)!;
      stored.status = 'down';
      stored.marks = { hp: 2, stress: 1, armor: 1 };
      stored.hope = 0;
      stored.scars = 0;
      stored.conditions = [
        { id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false },
      ];
      stored.effects = [
        {
          id: 'efecto',
          name: 'Efecto',
          text: '',
          from: '',
          duration: 'scene',
          changes: [],
          when: [],
          stacks: 1,
          vars: {},
        },
      ];
      stored.toggles = ['toggle'];
      stored.used = { accion: 1 };
      stored.tokens = { rasgo: 2 };
      stored.beastformId = content.ix.pack.beastforms[0]?.id ?? 'forma';
      db.saveCharacter(stored);
    });
    const remove = await app.request(`/dh/api/campaigns/${origin.id}`, {
      method: 'DELETE',
      headers: authHeaders('tok-ana'),
    });
    expect(remove.status).toBe(200);
    expect(db.getCharacter(kael.id)!.status).toBe('down');

    const target = await createCampaign(app, 'tok-ana', 'Destino');
    const seated = await app.request(`/dh/api/campaigns/${target.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: kael.id }),
    });
    expect(seated.status).toBe(200);
    const home = db.getCharacter(kael.id)!;
    expect(home.status).toBe('alive');
    expect(home.marks).toEqual({ hp: 0, stress: 0, armor: 0 });
    expect(home.conditions).toEqual([]);
    expect(home.effects).toEqual([]);
    expect(home.toggles).toEqual([]);
    expect(home.used).toEqual({});
    expect(home.tokens).toEqual({});
    expect(home.beastformId).toBeNull();
    expect(home.hope).toBe(2);
    expect(home.campaignId).toBe(target.id);
  });

  test('7. copia por personaje y por silla: original intacto, ajeno 404 y muerto con 6 cicatrices sale vivo con 0', async () => {
    const { app, db } = freshTest();
    const kael = await createCharacter(app, 'tok-ana', 'Kael');
    db.tx(() => {
      const stored = db.getCharacter(kael.id)!;
      stored.level = 3;
      stored.status = 'down';
      stored.marks = { hp: 2, stress: 1, armor: 1 };
      stored.hope = 1;
      stored.scars = 2;
      stored.conditions = [
        { id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false },
      ];
      stored.toggles = ['uno'];
      stored.used = { a: 1 };
      stored.tokens = { b: 2 };
      stored.beastformId = content.ix.pack.beastforms[0]?.id ?? 'forma';
      stored.story.connections = [
        { q: '¿Quién?', a: 'Alguien', withId: 'otro' },
        { q: '¿Dónde?', a: 'Allí', withId: null },
      ];
      stored.items.push({ id: 'reliquia', defId: null, name: 'Reliquia', qty: 1, note: '' });
      stored.gold = { handfuls: 2, bags: 1, chests: 0 };
      stored.createdAt = '2000-01-01T00:00:00.000Z';
      stored.updatedAt = '2000-01-02T00:00:00.000Z';
      db.saveCharacter(stored);
    });
    const originalJson = JSON.stringify(db.getCharacter(kael.id));

    const foreign = await app.request(`/dh/api/characters/${kael.id}/copy`, {
      method: 'POST',
      headers: authHeaders('tok-beto'),
    });
    expect(foreign.status).toBe(404);
    const copiedRes = await app.request(`/dh/api/characters/${kael.id}/copy`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(copiedRes.status).toBe(200);
    const copied = (await copiedRes.json()) as CharacterView & { id: string };
    expect(copied.id).toBe(copied.character.id);
    expect(copied.id).not.toBe(kael.id);
    expect(copied.sheet).toBeTruthy();
    expect(copied.character.campaignId).toBeNull();
    expect(copied.character.status).toBe('alive');
    expect(copied.character.marks).toEqual({ hp: 0, stress: 0, armor: 0 });
    expect(copied.character.conditions).toEqual([]);
    expect(copied.character.effects).toEqual([]);
    expect(copied.character.toggles).toEqual([]);
    expect(copied.character.used).toEqual({});
    expect(copied.character.tokens).toEqual({});
    expect(copied.character.beastformId).toBeNull();
    expect(copied.character.hope).toBe(2);
    expect(copied.character.scars).toBe(2);
    expect(copied.character.level).toBe(3);
    expect(copied.character.createdAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(copied.character.updatedAt).toBe(copied.character.createdAt);
    expect(copied.character.story.connections.every((entry) => entry.withId === null)).toBe(true);
    expect(copied.character.gold).toEqual({ handfuls: 2, bags: 1, chests: 0 });
    expect(copied.character.items.some((item) => item.id === 'reliquia')).toBe(true);
    expect(JSON.stringify(db.getCharacter(kael.id))).toBe(originalJson);

    const dead = await createCharacter(app, 'tok-ana', 'Muerto');
    db.tx(() => {
      const stored = db.getCharacter(dead.id)!;
      stored.status = 'dead';
      stored.scars = 6;
      stored.marks.hp = 4;
      stored.hope = 1;
      db.saveCharacter(stored);
    });
    const deadCopyRes = await app.request(`/dh/api/characters/${dead.id}/copy`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(deadCopyRes.status).toBe(200);
    const deadCopy = (await deadCopyRes.json()) as CharacterView;
    expect(deadCopy.character.status).toBe('alive');
    expect(deadCopy.character.scars).toBe(0);
    expect(deadCopy.character.marks).toEqual({ hp: 0, stress: 0, armor: 0 });
    expect(deadCopy.character.hope).toBe(2);
    expect(db.getCharacter(dead.id)!.status).toBe('dead');
    expect(db.getCharacter(dead.id)!.scars).toBe(6);

    const origin = await createCampaign(app, 'tok-ana', 'Con viajero');
    const traveler = await createCharacter(app, 'tok-ana', 'Viajero');
    const travelSeat = await app.request(`/dh/api/campaigns/${origin.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: traveler.id }),
    });
    expect(travelSeat.status).toBe(200);
    db.tx(() => {
      const stored = db.getCharacter(traveler.id)!;
      stored.status = 'dead';
      stored.scars = 6;
      stored.marks.hp = 3;
      db.saveCharacter(stored);
    });
    const travelerJson = JSON.stringify(db.getCharacter(traveler.id));
    const target = await createCampaign(app, 'tok-ana', 'Copia en mesa');
    const seatCopy = await app.request(`/dh/api/campaigns/${target.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: traveler.id, copy: true }),
    });
    expect(seatCopy.status).toBe(200);
    const targetView = (await seatCopy.json()) as CampaignView;
    expect(targetView.characters).toHaveLength(1);
    const copyInTable = targetView.characters[0]!.character;
    expect(copyInTable.id).not.toBe(traveler.id);
    expect(copyInTable.campaignId).toBe(target.id);
    expect(copyInTable.status).toBe('alive');
    expect(copyInTable.scars).toBe(0);
    expect(copyInTable.marks).toEqual({ hp: 0, stress: 0, armor: 0 });
    expect(db.getCharacter(copyInTable.id)?.campaignId).toBe(target.id);
    expect(JSON.stringify(db.getCharacter(traveler.id))).toBe(travelerJson);
  });

  test('8. relevar a un muerto anota que el nuevo se une, no que el muerto se va', async () => {
    const { app, db } = freshTest();
    const campaign = await createCampaign(app, 'tok-ana', 'Relevo');
    const dead = await createCharacter(app, 'tok-ana', 'Muerto');
    const seat = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: dead.id }),
    });
    expect(seat.status).toBe(200);
    setStatus(db, campaign.id, 'playing');
    db.tx(() => {
      const stored = db.getCharacter(dead.id)!;
      stored.status = 'dead';
      db.saveCharacter(stored);
    });
    const nima = await createCharacter(app, 'tok-ana', 'Nima');
    const replace = await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ characterId: nima.id }),
    });
    expect(replace.status).toBe(200);
    const replaced = (await replace.json()) as CampaignView;
    expect(replaced.characters.map((entry) => entry.character.id)).toEqual([nima.id]);
    expect(db.getCharacter(dead.id)!.campaignId).toBeNull();
    expect(db.getCharacter(nima.id)!.campaignId).toBe(campaign.id);
    const stored = db.getCampaign(campaign.id)!;
    expect(stored.members[0]!.previous).toEqual({ characterId: dead.id, level: 1 });
    const list = (await (await app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    })).json() as { messages: Message[] }).messages;
    expect(
      list.some(
        (message) => message.kind === 'event' && message.text === 'Nima se une a la historia.',
      ),
    ).toBe(true);
    expect(
      list.some(
        (message) => message.kind === 'event' && message.text.includes('Muerto sale de la historia'),
      ),
    ).toBe(false);
  });

  test('9. borrar mientras el DJ narra no deja mensajes ni errores después', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Respuesta tardía.', delay: 180 },
        { text: 'No debería guardarse.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Borrar narrando');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Sigo.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');

    const removed = await del(app, `/campaigns/${campaign.id}`, 'tok-ana');
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ ok: true });
    expect(app.db.getCampaign(campaign.id)).toBeNull();
    expect(app.db.getTurn(campaign.id)).toBeNull();
    const row = app.db.getCampaignRow(campaign.id)!;
    const doc = JSON.parse(row.doc) as { turn: { status: string; error: string | null } };
    expect(doc.turn.status).toBe('idle');
    expect(doc.turn.error).toBeNull();
    const afterDelete = app.db.listAllMessages(campaign.id, true).map((message) => message.text);
    await sleep(260);
    const later = app.db.listAllMessages(campaign.id, true).map((message) => message.text);
    expect(later).toEqual(afterDelete);
    expect(later.some((text) => text.includes('Respuesta tardía'))).toBe(false);
    expect(later.some((text) => text.includes('No debería guardarse'))).toBe(false);
    expect(doc.turn.status).toBe('idle');
    expect(doc.turn.error).toBeNull();
  });
});
