import { afterEach, describe, expect, test } from 'vitest';
import { LlmError } from '../src/gm/llm.ts';
import type { Aviso, Puente } from '../src/server/puente-tipos.ts';
import type { CampaignView, User } from '../src/shared/types.ts';
import {
  authHeaders,
  createCampaign,
  createCharacter,
  fakeGame,
  makeTestApp,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';

const apps: JuegoApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.cleanup();
});

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });

function fakePuente(options: { vivo?: boolean; lanza?: boolean } = {}) {
  const avisos: Aviso[] = [];
  const vistos: { userId: string; campaignId: string }[] = [];
  const puente: Puente = {
    vivo: options.vivo ?? true,
    actualiza: async () => undefined,
    admins: () => new Set<string>(),
    avisa: (lista) => {
      if (options.lanza) throw new Error('puente roto');
      avisos.push(...lista);
    },
    vistos: (userId, campaignId) => {
      if (options.lanza) throw new Error('puente roto');
      vistos.push({ userId, campaignId });
    },
    uso: () => undefined,
    cierra: () => undefined,
  };
  return { puente, avisos, vistos };
}

function call(name: string, args: Record<string, unknown>) {
  return { calls: [{ name, arguments: JSON.stringify(args) }] };
}

const plan = () =>
  call('entregar_plan', {
    titulo: 'El faro de sal',
    gancho: 'Algo llama bajo el agua.',
    mundo: 'Un puerto pequeño.',
    situacion: 'La marea sube.',
    frentes: ['El faro'],
    secretos: ['La llave'],
    pnj: ['Mira'],
    lugares: ['El muelle'],
    escena_inicial: 'Despertáis en el muelle.',
    tono: 'Intriga salada.',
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

async function waitIdle(app: JuegoApp, id: string): Promise<CampaignView> {
  let current!: CampaignView;
  await waitFor(async () => {
    current = await view(app, id);
    return current.turn.status === 'idle' && current.status === 'playing';
  });
  return current;
}

describe('novedades de la mesa', () => {
  test('al preparar avisa dh_lista a todos los desconectados y el primer turno no manda dh_turn', async () => {
    const bridge = fakePuente();
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Sigue la historia.' }],
      puente: bridge.puente,
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', '');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-beto', 'Nima');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: nima.id });

    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    await waitFor(() => bridge.avisos.some((aviso) => aviso.kind === 'dh_lista'));

    const listas = bridge.avisos.filter((aviso) => aviso.kind === 'dh_lista');
    expect(listas.map((aviso) => aviso.userId).sort()).toEqual(['42', '7']);
    for (const aviso of listas) {
      expect(aviso.body).toBe('La partida «El faro de sal» está lista para empezar.');
      expect(aviso.href).toBe(`/dh/partida/${campaign.id}`);
      expect(aviso.campaignId).toBe(campaign.id);
    }
    expect(bridge.avisos.filter((aviso) => aviso.kind === 'dh_turn')).toHaveLength(0);

    const unsubscribe = app.live.subscribe(campaign.id, '42', () => undefined);
    const said = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Miro la marea.',
      aside: false,
    });
    expect(said.status).toBe(202);
    await waitIdle(app, campaign.id);
    await waitFor(() => bridge.avisos.some((aviso) => aviso.kind === 'dh_turn'));
    const turnos = bridge.avisos.filter((aviso) => aviso.kind === 'dh_turn');
    expect(turnos).toHaveLength(1);
    expect(turnos[0]!.userId).toBe('7');
    expect(turnos[0]!.body).toBe('La historia avanzó en «El faro de sal».');
    expect(turnos[0]!.href).toBe(`/dh/partida/${campaign.id}`);
    expect(turnos[0]!.campaignId).toBe(campaign.id);
    unsubscribe();
  });

  test('al unirse alguien nuevo avisa al dueño, salvo si es él mismo o está conectado', async () => {
    const bridge = fakePuente();
    const { app, game, live } = makeTestApp({ puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Mesa de Ana');

    const join = await app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ code: campaign.code }),
    });
    expect(join.status).toBe(200);
    expect(bridge.avisos).toHaveLength(1);
    expect(bridge.avisos[0]).toEqual({
      userId: '42',
      kind: 'dh_friend_joined',
      body: 'Beto se unió a «Mesa de Ana».',
      href: `/dh/partida/${campaign.id}`,
      campaignId: campaign.id,
    });

    bridge.avisos.length = 0;
    const own = await app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ code: campaign.code }),
    });
    expect(own.status).toBe(200);
    expect(bridge.avisos).toHaveLength(0);

    game.users.set('tok-carla', {
      id: '99',
      username: 'Carla',
      avatar: null,
      isAdmin: false,
    });
    const unsubscribe = live.subscribe(campaign.id, '42', () => undefined);
    const joinedConnected = await app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-carla'),
      body: JSON.stringify({ code: campaign.code }),
    });
    expect(joinedConnected.status).toBe(200);
    expect(bridge.avisos).toHaveLength(0);
    unsubscribe();
    live.close();
  });

  test('un turno cancelado o con error no manda dh_turn', async () => {
    const bridge = fakePuente();
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Tarda demasiado.', delay: 200 },
        { error: new LlmError('El modelo falló.', { retry: false }) },
      ],
      puente: bridge.puente,
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Cancelaciones');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    await waitFor(() => bridge.avisos.some((aviso) => aviso.kind === 'dh_lista'));
    bridge.avisos.length = 0;

    const before = app.llm.requests.length;
    const said = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Espero.',
      aside: false,
    });
    expect(said.status).toBe(202);
    await waitFor(() => app.llm.requests.length > before);
    const undo = await post(app, `/campaigns/${campaign.id}/undo`, 'tok-ana');
    expect(undo.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'idle');
    expect(bridge.avisos.filter((aviso) => aviso.kind === 'dh_turn')).toHaveLength(0);

    const failing = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Fallo.',
      aside: false,
    });
    expect(failing.status).toBe(202);
    let current!: CampaignView;
    await waitFor(async () => {
      current = await view(app, campaign.id);
      return current.turn.status === 'error';
    });
    expect(bridge.avisos.filter((aviso) => aviso.kind === 'dh_turn')).toHaveLength(0);
  });

  test('una preparación fallida no manda dh_lista', async () => {
    const bridge = fakePuente();
    const app = makeJuegoApp({
      steps: [{ error: new LlmError('Sin plan.', { retry: false }) }],
      puente: bridge.puente,
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Tentativa');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    let current!: CampaignView;
    await waitFor(async () => {
      current = await view(app, campaign.id);
      return current.status === 'lobby' && current.turn.error !== null;
    });
    expect(bridge.avisos).toHaveLength(0);
  });

  test('abrir events marca vistos y un puente roto no tumba la partida', async () => {
    const bridge = fakePuente();
    const { app, live } = makeTestApp({ puente: bridge.puente });
    const campaign = await createCampaign(app, 'tok-ana', 'Eventos');
    const response = await app.request(`/dh/api/campaigns/${campaign.id}/events`, {
      headers: authHeaders('tok-ana'),
    });
    expect(response.status).toBe(200);
    expect(bridge.vistos).toEqual([{ userId: '42', campaignId: campaign.id }]);
    await response.body!.cancel();
    live.close();

    const roto = fakePuente({ lanza: true });
    const second = makeTestApp({ puente: roto.puente });
    const otra = await createCampaign(second.app, 'tok-ana', 'Resistente');
    const events = await second.app.request(`/dh/api/campaigns/${otra.id}/events`, {
      headers: authHeaders('tok-ana'),
    });
    expect(events.status).toBe(200);
    await events.body!.cancel();
    const join = await second.app.request('/dh/api/join', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ code: otra.code }),
    });
    expect(join.status).toBe(200);
    second.live.close();
  });
});

describe('cuenta: avatar y permisos para crear', () => {
  test('la cuenta se vuelve a leer solo con ?fresco=1 y trae la contraseña temporal', async () => {
    const game = fakeGame();
    const ana = { id: 42, username: 'Ana', avatar: { url: '/vieja.png' }, isAdmin: false };
    game.users.set('tok-ana', ana);
    const { app, live } = makeTestApp({ game });
    const lee = async (ruta: string): Promise<User> => {
      const response = await app.request(ruta, { headers: authHeaders('tok-ana') });
      return ((await response.json()) as { user: User }).user;
    };
    expect(await lee('/dh/api/me')).toMatchObject({ avatar: '/vieja.png', mustChangePassword: false });
    game.users.set('tok-ana', { ...ana, avatar: { url: '/nueva.png' }, mustChangePassword: true });
    expect((await lee('/dh/api/me')).avatar).toBe('/vieja.png');
    expect(await lee('/dh/api/me?fresco=1')).toMatchObject({
      avatar: '/nueva.png',
      mustChangePassword: true,
    });
    expect((await lee('/dh/api/me')).avatar).toBe('/nueva.png');
    live.close();
  });

  test('guarda avatar.url, acepta texto y aplica deletionDueAt y canCreate', async () => {
    const game = fakeGame();
    game.users.set('tok-ana', {
      id: 42,
      username: 'Ana',
      avatar: { url: '/assets/ana-nueva.png' },
      isAdmin: false,
      canCreateCampaigns: false,
      deletionDueAt: '2026-06-01T00:00:00.000Z',
    });
    const { app } = makeTestApp({ game });
    const me = await app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    expect(me.status).toBe(200);
    const body = (await me.json()) as { user: User };
    expect(body.user.avatar).toBe('/assets/ana-nueva.png');
    expect(body.user.canCreate).toBe(false);
    expect(body.user.deletionDueAt).toBe('2026-06-01T00:00:00.000Z');

    const blocked = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ title: 'No', frame: 'libre', premise: 'Sin permiso.', avoid: '' }),
    });
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({
      error: 'En este servidor las partidas las abre un administrador. Pídele un código para unirte.',
    });

    const beto = await app.request('/dh/api/me', { headers: authHeaders('tok-beto') });
    const betoBody = (await beto.json()) as { user: User };
    expect(betoBody.user.avatar).toBeNull();
    expect(betoBody.user.canCreate).toBe(true);
    const allowed = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ title: 'Sí', frame: 'libre', premise: 'Con permiso.', avoid: '' }),
    });
    expect(allowed.status).toBe(200);

    game.users.set('tok-ana', {
      id: 42,
      username: 'Ana',
      avatar: '/assets/ana-texto.png',
      isAdmin: false,
    });
    const fresh = makeTestApp({ game });
    const texto = await fresh.app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    const textoBody = (await texto.json()) as { user: User };
    expect(textoBody.user.avatar).toBe('/assets/ana-texto.png');
  });
});
