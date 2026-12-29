import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView, Message } from '../src/shared/types.ts';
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

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function view(app: JuegoApp, id: string): Promise<CampaignView> {
  const res = await app.app.request(`/dh/api/campaigns/${id}`, {
    headers: authHeaders('tok-ana'),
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

describe('secretos en el recorrido de juego', () => {
  test('ninguna respuesta ni aviso SSE filtra plan, notas secretas ni PV de adversarios', async () => {
    const adversary = content.ix.pack.adversaries.find(
      (entry) => entry.tier === 1 && entry.type === 'standard',
    )!;
    const app = makeJuegoApp({
      steps: [
        call('entregar_plan', {
          titulo: 'Puerto secreto',
          gancho: 'PLAN_SECRETO_UNICO',
          mundo: 'Mundo',
          situacion: 'Situación',
          frentes: ['Frente'],
          secretos: ['SECRETO_DEL_PLAN'],
          pnj: ['PNJ'],
          lugares: ['Lugar'],
          escena_inicial: 'Empieza.',
          tono: 'Tono',
        }),
        { text: 'Empieza la escena.' },
        call('iniciar_combate', {
          adversarios: [{ nombre: adversary.name, cantidad: 1 }],
        }),
        { text: 'Aparece el enemigo.' },
        { text: 'Fin.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Secretos');
    const char = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: char.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);

    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      doc.journal.push({
        id: 'nota-secreta',
        kind: 'fact',
        title: 'NOTA_SECRETA_UNICA',
        text: 'TEXTO_NOTA_SECRETA',
        state: '',
        knownBy: '',
        secret: true,
        portrait: null,
        updatedAt: new Date().toISOString(),
      });
      doc.countdowns.push({
        id: 'cuenta-secreta',
        name: 'CUENTA_SECRETA_UNICA',
        now: 2,
        start: 2,
        kind: 'manual',
        loop: false,
        effect: 'EFECTO_CUENTA_SECRETA',
        secret: true,
      });
      app.db.saveCampaign(doc);
    });

    const events: string[] = [];
    const unsubscribe = app.live.subscribe(campaign.id, '42', (event) => {
      events.push(JSON.stringify(event));
    });
    const responses: string[] = [];

    const fight = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Busco pelea.',
      aside: false,
    });
    responses.push(await fight.text());
    expect(fight.status).toBe(202);
    let current = await waitIdle(app, campaign.id);
    expect(current.scene.adversaries).toHaveLength(1);
    let foe = current.scene.adversaries[0]!;
    expect('hp' in foe).toBe(false);
    expect('hpMax' in foe).toBe(false);
    expect('stress' in foe).toBe(false);

    const currentDoc = app.db.getCampaign(campaign.id)!;
    const foeId = currentDoc.scene.adversaries[0]!.id;
    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      doc.scene.adversaries[0]!.hp = 987654;
      doc.scene.adversaries[0]!.hpMax = 987654;
      app.db.saveCampaign(doc);
    });
    const patchRes = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
      method: 'PATCH',
      headers: json('tok-ana'),
      body: JSON.stringify({ title: 'Otro título' }),
    });
    expect(patchRes.status).toBe(200);
    responses.push(await patchRes.text());
    await new Promise((resolve) => setTimeout(resolve, 60));
    current = await view(app, campaign.id);
    foe = current.scene.adversaries[0]!;
    expect('hp' in foe).toBe(false);
    expect(foe.id).toBe(foeId);

    responses.push(JSON.stringify(current));
    for (const path of [
      `/campaigns/${campaign.id}`,
      `/campaigns/${campaign.id}/messages`,
      '/campaigns',
      '/characters',
    ]) {
      const res = await app.app.request(`/dh/api${path}`, {
        headers: authHeaders('tok-ana'),
      });
      expect(res.status).toBe(200);
      responses.push(await res.text());
    }
    const messages = await app.app.request(`/dh/api/campaigns/${campaign.id}/messages`, {
      headers: authHeaders('tok-ana'),
    });
    expect(((await messages.json()) as { messages: Message[] }).messages.length).toBeGreaterThan(0);

    const all = [...responses, ...events].join('\n');
    for (const secret of [
      'PLAN_SECRETO_UNICO',
      'SECRETO_DEL_PLAN',
      'NOTA_SECRETA_UNICA',
      'TEXTO_NOTA_SECRETA',
      'CUENTA_SECRETA_UNICA',
      'EFECTO_CUENTA_SECRETA',
      '987654',
    ]) {
      expect(all, secret).not.toContain(secret);
    }
    expect(events.some((entry) => entry.includes('"type":"message"'))).toBe(true);
    unsubscribe();
  });
});
