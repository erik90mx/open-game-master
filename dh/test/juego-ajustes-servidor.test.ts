import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView, Character, CharacterView, Message } from '../src/shared/types.ts';
import {
  authHeaders,
  createCampaign,
  createCharacter,
  makeDraft,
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
    titulo: 'Ajustes',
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

async function setupPlaying(
  app: JuegoApp,
  options: { twoPlayers?: boolean; title?: string } = {},
) {
  const campaign = await createCampaign(app.app, 'tok-ana', options.title ?? 'Ajustes');
  const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
  let mira: { id: string; name: string } | null = null;
  await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
  if (options.twoPlayers) {
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });
  }
  const start = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
  expect(start.status).toBe(202);
  await waitIdle(app, campaign.id);
  return { campaign, kael, mira };
}

describe('ajustes de juego del servidor', () => {
  test('1. start pone el Miedo en los personajes sentados, no guarda copia input y repetir da 409', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Apertura inicial.' }] });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Inicio');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const mira = await createCharacter(app.app, 'tok-beto', 'Mira');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: mira.id });

    const first = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    expect(first.status).toBe(202);
    const second = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    expect(second.status).toBe(409);

    const current = await waitIdle(app, campaign.id);
    expect(current.fear).toBe(2);

    const undo = await post(app, `/campaigns/${campaign.id}/undo`, 'tok-ana');
    expect(undo.status).toBe(202);
    const afterUndo = await view(app, campaign.id);
    expect(afterUndo.status).toBe('playing');
    expect(afterUndo.fear).toBe(2);
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'gm' && message.text.includes('Apertura inicial'),
      ),
    ).toBe(true);
  });

  test('2. undo sin copia devuelve la vista tal cual y no cancela al DJ durante la apertura', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Apertura lenta.', delay: 150 }],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Sin copia');
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');

    const undo = await post(app, `/campaigns/${campaign.id}/undo`, 'tok-ana');
    expect(undo.status).toBe(202);
    const body = (await undo.json()) as { view: CampaignView };
    expect(body.view.status).toBe('playing');
    expect(body.view.turn.status).toBe('thinking');

    await waitIdle(app, campaign.id);
    expect(
      (await messages(app, campaign.id)).some((message) => message.text.includes('Apertura lenta')),
    ).toBe(true);
  });

  test('3. adjust y level responden 200 sin despertar al DJ y conservan la espera pendiente', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Probar ajustes',
          tipo: 'accion',
        }),
        { text: 'Después de los ajustes.' },
      ],
    });
    apps.push(app);
    const { campaign, kael } = await setupPlaying(app);
    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Actúo.',
      aside: false,
    });
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const pendingId = (await view(app, campaign.id)).turn.pending?.id;
    const beforeRequests = app.llm.requests.length;

    const adjusted = await post(app, `/campaigns/${campaign.id}/adjust`, 'tok-ana', {
      characterId: kael.id,
      res: 'hp',
      delta: -1,
    });
    expect(adjusted.status).toBe(200);
    expect(await adjusted.json()).toEqual({ ok: true });
    expect(app.db.getCharacter(kael.id)!.marks.hp).toBe(1);

    const leveled = await post(app, `/campaigns/${campaign.id}/level`, 'tok-ana');
    expect(leveled.status).toBe(200);
    expect(await leveled.json()).toEqual({ ok: true });
    expect(app.db.getCharacter(kael.id)!.levelsPending).toBe(1);

    expect(app.llm.requests.length).toBe(beforeRequests);
    const waiting = await view(app, campaign.id);
    expect(waiting.turn.status).toBe('waiting');
    expect(waiting.turn.pending?.type).toBe('roll');
    expect(waiting.turn.pending?.id).toBe(pendingId);
    expect((await messages(app, campaign.id)).some((message) => message.kind === 'event')).toBe(true);

    const roll = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(roll.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(
      (await messages(app, campaign.id)).some(
        (message) => message.kind === 'gm' && message.text.includes('Después de los ajustes'),
      ),
    ).toBe(true);
  });

  test('4. PATCH con equipo, cartas o toggles da 409 mientras el DJ trabaja; cosméticos y objetos pasan', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Respuesta lenta.', delay: 150 }],
    });
    apps.push(app);
    const { campaign, kael } = await setupPlaying(app);
    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Sigo.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');

    const listRes = await app.app.request('/dh/api/characters', {
      headers: authHeaders('tok-ana'),
    });
    const list = (await listRes.json()) as (CharacterView & { id: string })[];
    const own = list.find((entry) => entry.character.id === kael.id)!;
    const current = own.character;
    const toggleEffect = own.sheet.features
      .flatMap((feature) => feature.feature.effects)
      .find((effect) => effect.toggle)!;
    expect(toggleEffect).toBeTruthy();

    for (const body of [
      { gear: { key: `weapon:${current.equip.primary ?? 'sword'}`, move: 'on' } },
      { cards: current.cards },
      { toggles: [toggleEffect.id] },
    ]) {
      const response = await app.app.request(`/dh/api/characters/${kael.id}`, {
        method: 'PATCH',
        headers: json('tok-ana'),
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'El DJ está narrando; espera un momento.',
      });
    }

    const turnBefore = JSON.stringify(app.db.getTurn(campaign.id));
    const items = current.items.map((item, index) =>
      index === 0 ? { ...item, note: 'Nota nueva' } : { ...item },
    );
    const cosmetic = await app.app.request(`/dh/api/characters/${kael.id}`, {
      method: 'PATCH',
      headers: json('tok-ana'),
      body: JSON.stringify({
        name: 'Kael nuevo',
        look: 'Aspecto nuevo',
        portrait: '/retrato.png',
        notes: 'Notas nuevas',
        items,
      }),
    });
    expect(cosmetic.status).toBe(200);
    const stored = app.db.getCharacter(kael.id)!;
    expect(stored.name).toBe('Kael nuevo');
    expect(stored.look).toBe('Aspecto nuevo');
    expect(stored.portrait).toBe('/retrato.png');
    expect(stored.story.notes).toBe('Notas nuevas');
    expect(stored.items[0]!.note).toBe('Nota nueva');
    expect((await view(app, campaign.id)).turn.status).toBe('thinking');
    expect(JSON.stringify(app.db.getTurn(campaign.id))).toBe(turnBefore);

    await waitIdle(app, campaign.id);
    expect(
      (await messages(app, campaign.id)).some((message) => message.text.includes('Respuesta lenta')),
    ).toBe(true);
  });

  test('5. restore de una copia en thinking o writing deja la partida idle y sin documento de turno', async () => {
    const { app, db, table, live } = makeTestApp();
    try {
      const campaign = await createCampaign(app, 'tok-ana', 'Restaurar');
      for (const status of ['thinking', 'writing'] as const) {
        table.updateTable(campaign.id, (g) => {
          g.c.turn.status = status;
        });
        db.tx(() => {
          db.saveTurn(campaign.id, {
            messages: [],
            queue: [],
            waiting: null,
            notes: [],
            rounds: 0,
            nudged: false,
            input: 'Turno en curso.',
            upTo: 0,
          });
        });
        table.snapshot(campaign.id, 'llm');
        table.updateTable(campaign.id, (g) => {
          g.c.title = `Cambio ${status}`;
        });

        const restored = table.restore(campaign.id, 'llm');
        expect(restored?.view.turn.status).toBe('idle');
        expect(db.getCampaign(campaign.id)!.turn.status).toBe('idle');
        expect(db.getTurn(campaign.id)).toBeNull();
      }
    } finally {
      live.close();
    }
  });

  test('6. say sin aside durante un descanso da 409 según quien ya eligió', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Inicio.' }] });
    apps.push(app);
    const { campaign } = await setupPlaying(app, { twoPlayers: true });
    const rest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', { rest: 'short' });
    expect(rest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');

    const beforeChoice = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Hablemos.',
      aside: false,
    });
    expect(beforeChoice.status).toBe(409);
    expect(await beforeChoice.json()).toEqual({
      error: 'Primero elijan sus acciones de descanso.',
    });

    const moves = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [{ move: 'prepare' }],
    });
    expect(moves.status).toBe(202);
    const afterChoice = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Hablemos otra vez.',
      aside: false,
    });
    expect(afterChoice.status).toBe(409);
    expect(await afterChoice.json()).toEqual({
      error: 'Falta que Mira elija sus acciones de descanso.',
    });
  });

  test('7. roll acepta with para la tirada en equipo', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Equipo',
          tipo: 'accion',
        }),
        { text: 'Juntos.' },
      ],
    });
    apps.push(app);
    const { campaign, kael, mira } = await setupPlaying(app, { twoPlayers: true });
    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Lo intento con Mira.',
      aside: false,
    });
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    app.db.tx(() => {
      const stored = app.db.getCharacter(kael.id)!;
      stored.hope = 5;
      app.db.saveCharacter(stored);
    });

    const roll = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
      with: mira!.id,
    });
    expect(roll.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(app.db.getCharacter(kael.id)!.used.tag).toBe(1);
    expect(JSON.stringify(await messages(app, campaign.id))).toContain('actúan en equipo');
  });

  test('8. POST /characters sin portrait lo deja en null', async () => {
    const { app, db, live } = makeTestApp();
    try {
      const draft = makeDraft('Sin retrato');
      delete (draft as Partial<typeof draft>).portrait;
      const response = await app.request('/dh/api/characters', {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify(draft),
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as { id: string; character: Character };
      expect(body.character.portrait).toBeNull();
      expect(db.getCharacter(body.character.id)!.portrait).toBeNull();
    } finally {
      live.close();
    }
  });
});
