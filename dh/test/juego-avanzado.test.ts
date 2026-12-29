import { readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { TurnDoc } from '../src/gm/turn.ts';
import { LlmError } from '../src/gm/llm.ts';
import type { CampaignView, CharacterView, Message } from '../src/shared/types.ts';
import { backupIfDue } from '../src/server/backup.ts';
import { openDatabase } from '../src/server/db.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  makeDraft,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';

const apps: JuegoApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.cleanup();
});

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const call = (name: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  calls: [{ name, arguments: JSON.stringify(args) }],
  ...extra,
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

async function setupPlaying(app: JuegoApp, title = 'Prueba') {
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

const plan = (extra: Record<string, unknown> = {}) =>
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
    ...extra,
  });

describe('juego: casos avanzados', () => {
  test('retry repite la llamada del DJ tras un error y continue reanuda el turno', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { error: new LlmError('El modelo no está disponible por ahora.', { retry: false }) },
        { text: 'Respuesta tras repetir.' },
        { error: new LlmError('Otro fallo.', { retry: false }) },
        { text: 'Respuesta tras continuar.' },
      ],
    });
    apps.push(app);
    const { campaign } = await setupPlaying(app);

    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Hago una cosa.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'error');
    const retry = await post(app, `/campaigns/${campaign.id}/retry`, 'tok-ana');
    expect(retry.status).toBe(202);
    await waitIdle(app, campaign.id);
    let list = await messageList(app, campaign.id);
    expect(list.some((m) => m.kind === 'gm' && m.text.includes('repetir'))).toBe(true);
    expect(list.filter((m) => m.kind === 'player')).toHaveLength(1);

    const say2 = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Otra cosa.',
      aside: false,
    });
    expect(say2.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'error');
    const cont = await post(app, `/campaigns/${campaign.id}/continue`, 'tok-ana');
    expect(cont.status).toBe(202);
    await waitIdle(app, campaign.id);
    list = await messageList(app, campaign.id);
    expect(list.some((m) => m.kind === 'gm' && m.text.includes('continuar'))).toBe(true);
  });

  test('reinicio a media espera continúa y thinking se retoma al arrancar', async () => {
    const app1 = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Puente roto',
          tipo: 'accion',
        }),
      ],
    });
    apps.push(app1);
    const { campaign } = await setupPlaying(app1);
    const say = await post(app1, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Cruzo.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => (await view(app1, campaign.id)).turn.pending?.type === 'roll');

    const app2 = makeJuegoApp({
      db: app1.db,
      game: app1.game,
      dataDir: app1.dataDir,
      steps: [{ text: 'Sigue tras reiniciar.' }],
    });
    apps.push(app2);
    const roll = await post(app2, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(roll.status).toBe(202);
    await waitIdle(app2, campaign.id);
    expect((await messageList(app2, campaign.id)).some((m) => m.text?.includes('reiniciar'))).toBe(true);

    // Simula un turno que quedó en thinking al caer el proceso.
    const app3 = makeJuegoApp({
      db: app1.db,
      game: app1.game,
      dataDir: app1.dataDir,
      steps: [
        plan(),
        { text: 'Inicio 2.' },
      ],
    });
    apps.push(app3);
    const campaign2 = await createCampaign(app3.app, 'tok-ana', 'Reinicio');
    const char2 = await createCharacter(app3.app, 'tok-ana', 'Kael 2');
    await post(app3, `/campaigns/${campaign2.id}/seat`, 'tok-ana', { characterId: char2.id });
    await post(app3, `/campaigns/${campaign2.id}/start`, 'tok-ana');
    await waitIdle(app3, campaign2.id);
    const seq = app3.db.lastSeq(campaign2.id);
    const doc: TurnDoc = {
      messages: [{ role: 'user', content: '[MESA AHORA]\n...\n[JUGADA]\nRetoma el turno.' }],
      queue: [],
      waiting: null,
      notes: [],
      rounds: 0,
      nudged: false,
      input: 'Retoma el turno.',
      upTo: seq,
    };
    app3.db.tx(() => {
      app3.db.saveTurn(campaign2.id, doc);
      const stored = app3.db.getCampaign(campaign2.id)!;
      stored.turn.status = 'thinking';
      app3.db.saveCampaign(stored);
    });
    const app4 = makeJuegoApp({
      db: app1.db,
      game: app1.game,
      dataDir: app1.dataDir,
      steps: [{ text: 'Retomado al arrancar.' }],
    });
    apps.push(app4);
    await waitIdle(app4, campaign2.id);
    expect(
      (await messageList(app4, campaign2.id)).some((m) => m.text?.includes('arrancar')),
    ).toBe(true);
  });

  test('permisos: miembro ajeno 404, espera de otro 409 con nombre, dueño responde por otro y no-miembro 403', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Nima',
          rasgo: 'instinto',
          dificultad: 10,
          motivo: 'Escuchar',
          tipo: 'accion',
        }),
        { text: 'Oye algo.' },
      ],
    });
    apps.push(app);
    app.game.users.set('tok-carla', { id: '99', username: 'Carla', avatar: null, isAdmin: false });
    const campaign = await createCampaign(app.app, 'tok-ana', 'Permisos');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-beto', 'Nima');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: nima.id });
    const start = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    expect(start.status).toBe(202);
    await waitIdle(app, campaign.id);
    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Escucha, Nima.',
      aside: false,
    });
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');

    const otherPending = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(otherPending.status).toBe(409);
    expect(((await otherPending.json()) as { error: string }).error).toContain('Nima');
    const defendPending = await post(app, `/campaigns/${campaign.id}/defend`, 'tok-beto', {
      options: {},
    });
    expect(defendPending.status).toBe(409);
    expect(((await defendPending.json()) as { error: string }).error).toContain('Nima');
    const deathPending = await post(app, `/campaigns/${campaign.id}/death`, 'tok-beto', {
      move: 'avoid',
    });
    expect(deathPending.status).toBe(409);
    expect(((await deathPending.json()) as { error: string }).error).toContain('Nima');

    const nonOwnerOther = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-beto', {
      characterId: kael.id,
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(nonOwnerOther.status).toBe(403);

    const ownerOther = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      characterId: nima.id,
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(ownerOther.status).toBe(202);
    await waitIdle(app, campaign.id);

    const outsiderBodies: Array<[string, unknown]> = [
      ['/say', { text: 'Hola', aside: false }],
      ['/attack', { weaponId: null, targets: [kael.id] }],
      ['/use', { sourceId: 'x', actionId: 'y' }],
      ['/roll', { experiences: [] }],
      ['/defend', { options: {} }],
      ['/rest', { rest: 'short' }],
      ['/rest/moves', { moves: [] }],
      ['/death', { move: 'avoid' }],
      ['/adjust', { characterId: kael.id, res: 'hp', delta: 1 }],
    ];
    for (const [path, body] of outsiderBodies) {
      const response = await post(app, `/campaigns/${campaign.id}${path}`, 'tok-carla', body);
      expect(response.status, path).toBe(404);
    }
    for (const path of ['/level', '/rest/finish', '/undo', '/retry', '/continue', '/start']) {
      const response = await post(app, `/campaigns/${campaign.id}${path}`, 'tok-carla');
      expect(response.status, path).toBe(404);
    }
    const gm = (await messageList(app, campaign.id)).find((m) => m.kind === 'gm')!;
    const outsiderVoice = await get(app, `/campaigns/${campaign.id}/voice/${gm.id}`, 'tok-carla');
    expect(outsiderVoice.status).toBe(404);
  });

  test('inconsciente o muerto: actuar da 400, death con blaze y palabras sí', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        { text: 'Has muerto con gloria.' },
      ],
    });
    apps.push(app);
    const { campaign, char } = await setupPlaying(app);
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.status = 'down';
      stored.marks.hp = 99;
      app.db.saveCharacter(stored);
    });
    const blocked = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Hablo.',
      aside: false,
    });
    expect(blocked.status).toBe(400);
    const blockedAttack = await post(app, `/campaigns/${campaign.id}/attack`, 'tok-ana', {
      weaponId: null,
      targets: [char.id],
    });
    expect(blockedAttack.status).toBe(400);

    const death = await post(app, `/campaigns/${campaign.id}/death`, 'tok-ana', {
      move: 'blaze',
      words: '¡Por el puerto!',
    });
    expect(death.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect(app.db.getCharacter(char.id)!.status).toBe('dead');
    const requests = JSON.stringify(app.llm.requests.at(-1)?.messages ?? []);
    expect(requests).toContain('¡Por el puerto!');
    const deadAgain = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', {
      rest: 'short',
    });
    expect(deadAgain.status).toBe(400);
  });

  test('say cancela una tirada pedida por el DJ, startSession a las 6 h y rest/finish solo del dueño', async () => {
    const app = makeJuegoApp({
      steps: [
        plan(),
        { text: 'Inicio.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Saltar',
          tipo: 'accion',
        }),
        { text: 'No saltas; corres.' },
        { text: 'Nueva sesión.' },
        { text: 'Fin del descanso.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Sesión');
    await post(app, '/join', 'tok-beto', { code: campaign.code });
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-beto', 'Nima');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: kael.id });
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-beto', { characterId: nima.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Salto.',
      aside: false,
    });
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const instead = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Mejor corro.',
      aside: false,
    });
    expect(instead.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect((await view(app, campaign.id)).turn.pending).toBeNull();
    expect(JSON.stringify(app.llm.requests.at(-1)?.messages ?? [])).toContain(
      'Kael, en vez de tirar: Mejor corro.',
    );

    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      doc.session.lastActivityAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
      app.db.saveCampaign(doc);
    });
    await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Sigo.',
      aside: false,
    });
    await waitIdle(app, campaign.id);
    expect((await view(app, campaign.id)).session.number).toBe(2);
    expect((await messageList(app, campaign.id)).some((m) => m.text.includes('sesión 2'))).toBe(true);

    const rest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', { rest: 'short' });
    expect(rest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const notOwner = await post(app, `/campaigns/${campaign.id}/rest/finish`, 'tok-beto');
    expect(notOwner.status).toBe(403);
    const owner = await post(app, `/campaigns/${campaign.id}/rest/finish`, 'tok-ana');
    expect(owner.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect((await view(app, campaign.id)).turn.pending).toBeNull();

    const usage = app.db.listUsage(campaign.id) as Array<{
      purpose: string;
      prompt_tokens: number;
      completion_tokens: number;
      ms: number;
    }>;
    expect(usage.length).toBeGreaterThanOrEqual(app.llm.requests.length - 1);
    expect(usage.some((entry) => entry.purpose === 'plan')).toBe(true);
    expect(usage.some((entry) => entry.purpose === 'turno')).toBe(true);
    expect(usage.every((entry) => typeof entry.ms === 'number')).toBe(true);
  });

  test('suggest usa el modelo y guarda usage con propósito personaje', async () => {
    const app = makeJuegoApp({
      steps: [
        call(
          'entregar_personaje',
          { nombre: 'Nuevo', aspecto: 'Alto y sereno.' },
          { usage: { prompt: 13, completion: 7 }, ms: 21 },
        ),
      ],
    });
    apps.push(app);
    const draft = makeDraft('Borrador');
    const response = await post(app, '/characters/suggest', 'tok-ana', {
      draft,
      want: 'nombre, aspecto',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ nombre: 'Nuevo', aspecto: 'Alto y sereno.' });
    const rows = app.db.listUsage() as Array<{
      purpose: string;
      prompt_tokens: number;
      completion_tokens: number;
      ms: number;
    }>;
    expect(rows.at(-1)).toMatchObject({
      purpose: 'personaje',
      prompt_tokens: 13,
      completion_tokens: 7,
      ms: 21,
    });
  });

  test('PATCH en partida usa el motor y cobra el Estrés de cambiar equipo o cartas', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Inicio.' }] });
    apps.push(app);
    const { campaign, char } = await setupPlaying(app);
    const altWeapon = content.ix.pack.weapons.find(
      (weapon) => weapon.tier === 1 && weapon.hands === 1 && !weapon.secondary,
    )!;
    const extraCard = content.ix.pack.cards.find((card) => card.level === 1)!;
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      if (stored.equip.primary !== altWeapon.id) stored.equip.stowed = [altWeapon.id];
      if (!stored.cards.some((card) => card.id === extraCard.id)) {
        stored.cards.push({ id: extraCard.id, loadout: false });
      }
      app.db.saveCharacter(stored);
      const doc = app.db.getCampaign(campaign.id)!;
      doc.scene.kind = 'combat';
      app.db.saveCampaign(doc);
    });
    const viewRes = await get(app, `/characters`);
    const own = ((await viewRes.json()) as (CharacterView & { id: string })[]).find(
      (entry) => entry.character.id === char.id,
    )!;
    const toggleEffect = own.sheet.features
      .flatMap((feature) => feature.feature.effects)
      .find((effect) => effect.toggle);
    const beforeStress = own.character.marks.stress;

    if (own.character.equip.primary !== altWeapon.id) {
      const equipRes = await app.app.request(`/dh/api/characters/${char.id}`, {
        method: 'PATCH',
        headers: json('tok-ana'),
        body: JSON.stringify({
          gear: { key: `weapon:${altWeapon.id}`, move: 'on', pays: true },
        }),
      });
      expect(equipRes.status).toBe(200);
      expect(app.db.getCharacter(char.id)!.equip.primary).toBe(altWeapon.id);
      expect(app.db.getCharacter(char.id)!.marks.stress).toBe(beforeStress + 1);
    }

    const current = app.db.getCharacter(char.id)!;
    const handCard = current.cards.find((card) => card.loadout)!;
    const vaultCard = current.cards.find((card) => !card.loadout)!;
    const cardRes = await app.app.request(`/dh/api/characters/${char.id}`, {
      method: 'PATCH',
      headers: json('tok-ana'),
      body: JSON.stringify({
        cards: current.cards.map((card) => ({
          id: card.id,
          loadout: card.id === vaultCard.id ? true : card.id === handCard.id ? false : card.loadout,
        })),
      }),
    });
    expect(cardRes.status).toBe(200);
    const afterCards = app.db.getCharacter(char.id)!;
    expect(afterCards.cards.find((card) => card.id === vaultCard.id)!.loadout).toBe(true);
    expect(afterCards.cards.find((card) => card.id === handCard.id)!.loadout).toBe(false);

    if (toggleEffect) {
      const toggleRes = await app.app.request(`/dh/api/characters/${char.id}`, {
        method: 'PATCH',
        headers: json('tok-ana'),
        body: JSON.stringify({ toggles: [toggleEffect.id] }),
      });
      expect(toggleRes.status).toBe(200);
      expect(app.db.getCharacter(char.id)!.toggles).toContain(toggleEffect.id);
    }
  });

  test('respaldo diario al arrancar, cada 24 h y conserva 14', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-backup-'));
    try {
      const db = openDatabase(':memory:');
      db.setMeta('prueba', '1');
      const first = await backupIfDue({ db, dataDir: dir, now: () => Date.parse('2026-03-10T12:00:00Z') });
      expect(first).toBe(join(dir, 'respaldos', 'mesa-2026-03-10.db'));
      expect(readFileSync(first!).length).toBeGreaterThan(0);
      const second = await backupIfDue({ db, dataDir: dir, now: () => Date.parse('2026-03-11T06:00:00Z') });
      expect(second).toBeNull();
      const third = await backupIfDue({ db, dataDir: dir, now: () => Date.parse('2026-03-12T13:00:00Z') });
      expect(third).toBe(join(dir, 'respaldos', 'mesa-2026-03-12.db'));

      const respaldos = join(dir, 'respaldos');
      for (let day = 1; day <= 20; day += 1) {
        const name = `mesa-2025-01-${String(day).padStart(2, '0')}.db`;
        const path = join(respaldos, name);
        writeFileSync(path, 'viejo');
        const time = new Date(2025, 0, day);
        utimesSync(path, time, time);
      }
      await backupIfDue({ db, dataDir: dir, now: () => Date.parse('2026-03-20T12:00:00Z') });
      const files = readdirSync(respaldos).filter((name) => name.endsWith('.db'));
      expect(files.length).toBeLessThanOrEqual(14);

      const app = makeJuegoApp({ dataDir: dir });
      apps.push(app);
      await waitFor(() =>
        readdirSync(join(dir, 'respaldos')).some((name) => name.endsWith('.db')),
      );
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
