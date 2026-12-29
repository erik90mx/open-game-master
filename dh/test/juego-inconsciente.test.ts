import { afterEach, describe, expect, test } from 'vitest';
import type { AdversaryInstance, CampaignView, Message, PendingRest } from '../src/shared/types.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';

const apps: JuegoApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.cleanup();
});

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const call = (name: string, args: Record<string, unknown>) => ({
  calls: [{ name, arguments: JSON.stringify(args) }],
});
const plan = () =>
  call('entregar_plan', {
    titulo: 'La prueba',
    gancho: 'SECRETO_PLAN',
    mundo: 'Un puerto antiguo.',
    situacion: 'Algo se acerca.',
    frentes: ['Una tormenta'],
    secretos: ['Un secreto'],
    pnj: ['Un marinero'],
    lugares: ['El muelle'],
    escena_inicial: 'Algo empieza.',
    tono: 'Aventura',
  });

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function get(app: JuegoApp, path: string, token = 'tok-ana') {
  return app.app.request(`/dh/api${path}`, { headers: authHeaders(token) });
}

async function view(app: JuegoApp, id: string, token = 'tok-ana'): Promise<CampaignView> {
  const res = await get(app, `/campaigns/${id}`, token);
  expect(res.status).toBe(200);
  return (await res.json()) as CampaignView;
}

async function messageList(app: JuegoApp, id: string, token = 'tok-ana'): Promise<Message[]> {
  const res = await get(app, `/campaigns/${id}/messages`, token);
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

async function setupSolo(app: JuegoApp, title = 'Prueba') {
  const campaign = await createCampaign(app.app, 'tok-ana', title);
  const char = await createCharacter(app.app, 'tok-ana', 'Kael');
  const seat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
    characterId: char.id,
  });
  expect(seat.status).toBe(200);
  const start = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
  expect(start.status).toBe(202);
  await waitIdle(app, campaign.id);
  return { campaign, char };
}

function setDown(app: JuegoApp, characterId: string): void {
  app.db.tx(() => {
    const stored = app.db.getCharacter(characterId)!;
    stored.status = 'down';
    stored.marks.hp = 0;
    app.db.saveCharacter(stored);
  });
}

describe('juego inconsciente', () => {
  test('a solas caído y sin espera: say y descanso corto dan 400; descanso largo y movimientos despiertan y el DJ contesta', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Despierta y el DJ contesta.' }],
    });
    apps.push(app);
    const { campaign, char } = await setupSolo(app);
    setDown(app, char.id);

    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Hablo.',
      aside: false,
    });
    expect(say.status).toBe(400);
    expect(await say.json()).toEqual({ error: 'Kael no puede actuar ahora mismo.' });

    const shortRest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', {
      rest: 'short',
    });
    expect(shortRest.status).toBe(400);
    expect(await shortRest.json()).toEqual({ error: 'Kael no puede actuar ahora mismo.' });

    const longRest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', {
      rest: 'long',
    });
    expect(longRest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const pending = (await view(app, campaign.id)).turn.pending as PendingRest;
    expect(pending.choices[char.id]).toBeNull();

    const moves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [],
    });
    expect(moves.status).toBe(202);
    await waitIdle(app, campaign.id);
    const after = await view(app, campaign.id);
    expect(after.characters.find((entry) => entry.character.id === char.id)!.character.status).toBe('alive');
    expect(after.turn.pending).toBeNull();
    expect(
      (await messageList(app, campaign.id)).some(
        (message) => message.kind === 'gm' && message.text.includes('Despierta y el DJ contesta'),
      ),
    ).toBe(true);
  });

  test('si seguía el combate, el descanso largo del caído lo cierra con se_van', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Fin del descanso.' }],
    });
    apps.push(app);
    const { campaign, char } = await setupSolo(app);
    const def = content.ix.pack.adversaries[0]!;
    const adversary: AdversaryInstance = {
      id: 'adv1',
      defId: def.id,
      name: def.name,
      hp: def.hp,
      hpMax: def.hp,
      stress: def.stress,
      stressMax: def.stress,
      difficulty: def.difficulty,
      range: 'melee',
      engaged: [],
      conditions: [],
      effects: [],
      used: {},
      tokens: {},
      defeated: false,
      known: true,
      fate: null,
      portrait: null,
    };
    app.db.tx(() => {
      const stored = app.db.getCampaign(campaign.id)!;
      stored.scene.kind = 'combat';
      stored.scene.adversaries = [adversary];
      app.db.saveCampaign(stored);
      const pc = app.db.getCharacter(char.id)!;
      pc.status = 'down';
      pc.marks.hp = 0;
      app.db.saveCharacter(pc);
    });

    const longRest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', {
      rest: 'long',
    });
    expect(longRest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const current = await view(app, campaign.id);
    expect(current.scene.kind).toBe('exploration');
    expect(current.scene.adversaries[0]!.defeated).toBe(true);
    expect(current.scene.adversaries[0]!.fate).toBe('fled');
    expect(
      (await messageList(app, campaign.id)).some((message) =>
        message.text.includes('Los que quedaban se van'),
      ),
    ).toBe(true);

    const moves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [],
    });
    expect(moves.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect((await view(app, campaign.id)).characters[0]!.character.status).toBe('alive');
  });

  test('con un compañero de pie, el caído no pide descanso largo pero sí elige cuando el compañero lo pide', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Descanso narrado.' }],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Dos');
    expect((await post(app, '/join', 'tok-beto', { code: campaign.code })).status).toBe(200);
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    expect(
      (await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id })).status,
    ).toBe(200);
    expect(
      (await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id })).status,
    ).toBe(200);
    expect((await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana')).status).toBe(202);
    await waitIdle(app, campaign.id);
    setDown(app, kael.id);

    const fallenAsks = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', {
      rest: 'long',
    });
    expect(fallenAsks.status).toBe(400);
    expect(await fallenAsks.json()).toEqual({ error: 'Kael no puede actuar ahora mismo.' });

    const companionAsks = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-beto', {
      rest: 'long',
    });
    expect(companionAsks.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const pending = (await view(app, campaign.id)).turn.pending as PendingRest;
    expect(pending.choices[kael.id]).toBeNull();
    expect(pending.choices[mira.id]).toBeNull();

    const fallenMoves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [{ move: 'prepare' }],
    });
    expect(fallenMoves.status).toBe(202);
    const mid = (await view(app, campaign.id)).turn.pending as PendingRest;
    expect(mid.choices[kael.id]).not.toBeNull();

    const companionMoves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-beto', {
      moves: [{ move: 'prepare' }],
    });
    expect(companionMoves.status).toBe(202);
    await waitIdle(app, campaign.id);
    const after = await view(app, campaign.id);
    expect(after.characters.find((entry) => entry.character.id === kael.id)!.character.status).toBe(
      'alive',
    );
    expect(
      (await messageList(app, campaign.id)).some(
        (message) => message.kind === 'gm' && message.text.includes('Descanso narrado'),
      ),
    ).toBe(true);
  });

  test('sin nadie en pie no se piden sugerencias al cerrar el turno', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Nadie queda en pie.' }],
    });
    apps.push(app);
    const { campaign, char } = await setupSolo(app);
    setDown(app, char.id);
    let suggestionCalls = 0;
    const original = app.llm.chat.bind(app.llm);
    app.llm.chat = async (messages, opts) => {
      if (opts?.purpose === 'sugerencias') suggestionCalls += 1;
      return original(messages, opts);
    };

    const death = await post(app, `/campaigns/${campaign.id}/death`, 'tok-ana', {
      move: 'blaze',
    });
    expect(death.status).toBe(202);
    await waitIdle(app, campaign.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(suggestionCalls).toBe(0);
    expect(app.db.getCharacter(char.id)!.status).toBe('dead');
    expect(
      (await messageList(app, campaign.id)).some(
        (message) => message.kind === 'gm' && message.text.includes('Nadie queda en pie'),
      ),
    ).toBe(true);
  });

  test('purga: a los 29 días no borra y a los 31 desaparecen partida, mensajes y miembros; los personajes quedan', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Inicio.' }] });
    apps.push(app);
    const { campaign, char } = await setupSolo(app);
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const cutoff = new Date(now - 30 * day).toISOString();

    app.db.hideCampaign(campaign.id, new Date(now - 29 * day).toISOString());
    expect(app.db.purgeCampaigns(cutoff)).toBe(0);
    expect(app.db.getCampaign(campaign.id, true)).not.toBeNull();
    expect(app.db.countMessages(campaign.id)).toBeGreaterThan(0);
    expect(app.db.isMember(campaign.id, '42')).toBe(true);
    expect(app.db.getCharacter(char.id)!.campaignId).toBe(campaign.id);

    app.db.hideCampaign(campaign.id, new Date(now - 31 * day).toISOString());
    expect(app.db.purgeCampaigns(cutoff)).toBe(1);
    expect(app.db.getCampaign(campaign.id, true)).toBeNull();
    expect(app.db.countMessages(campaign.id)).toBe(0);
    expect(app.db.isMember(campaign.id, '42')).toBe(false);
    const quedado = app.db.getCharacter(char.id);
    expect(quedado).not.toBeNull();
    expect(quedado!.campaignId).toBeNull();
  });
});
