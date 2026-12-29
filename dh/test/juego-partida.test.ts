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

function call(name: string, args: Record<string, unknown>) {
  return { calls: [{ name, arguments: JSON.stringify(args) }] };
}

async function view(app: JuegoApp, id: string, token = 'tok-ana'): Promise<CampaignView> {
  const response = await app.app.request(`/dh/api/campaigns/${id}`, {
    headers: authHeaders(token),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as CampaignView;
}

async function messages(app: JuegoApp, id: string, token = 'tok-ana'): Promise<Message[]> {
  const response = await app.app.request(`/dh/api/campaigns/${id}/messages`, {
    headers: authHeaders(token),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { messages: Message[] }).messages;
}

async function waitIdle(app: JuegoApp, id: string): Promise<CampaignView> {
  let current!: CampaignView;
  await waitFor(async () => {
    current = await view(app, id);
    return current.turn.status === 'idle' && current.status === 'playing';
  });
  return current;
}

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('juego por HTTP', () => {
  test('partida completa: crear, unirse, sentar, empezar, hablar, tirada, combate, defenderse, descanso, nivel y deshacer', async () => {
    const adversary = content.ix.pack.adversaries.find((entry) => entry.tier === 1 && entry.type === 'standard')!;
    const planArgs = {
      titulo: 'El puerto de prueba',
      gancho: 'GANCHO_SECRETO',
      mundo: 'Un puerto de niebla.',
      situacion: 'Los barcos no vuelven.',
      frentes: ['La marea'],
      secretos: ['El faro'],
      pnj: ['El tabernero'],
      lugares: ['El muelle'],
      escena_inicial: 'Amanece en el puerto.',
      tono: 'Aventura',
    };
    const app = makeJuegoApp({
      steps: [
        call('entregar_plan', planArgs),
        { text: 'Amanece en el puerto.' },
        call('pedir_tirada', {
          personajes: 'Kael',
          rasgo: 'agilidad',
          dificultad: 12,
          motivo: 'Mirar el muelle',
          tipo: 'accion',
        }),
        { text: 'Ves un cofre entre las redes.' },
        call('iniciar_combate', {
          adversarios: [{ nombre: adversary.name, cantidad: 1 }],
        }),
        { text: `Un ${adversary.name} aparece.` },
        call('activar_adversario', {
          adversario: adversary.name,
          accion: 'ataque',
          objetivos: ['Kael'],
        }),
        { text: 'El golpe te alcanza.' },
        { text: 'Golpeas con fuerza.' },
        { text: 'Descansáis junto al fuego.' },
        { text: 'El grupo se fortalece.' },
        { text: 'El puerto queda en silencio.' },
      ],
    });
    apps.push(app);

    const campaign = await createCampaign(app.app, 'tok-ana', '');
    expect(campaign.title).toBe('');
    const join = await post(app, '/join', 'tok-beto', { code: campaign.code });
    expect(join.status).toBe(200);
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-beto', 'Nima');
    for (const [token, id] of [
      ['tok-ana', kael.id],
      ['tok-beto', nima.id],
    ] as const) {
      const seat = await post(app, `/campaigns/${campaign.id}/seat`, token, { characterId: id });
      expect(seat.status).toBe(200);
    }

    const start = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    expect(start.status).toBe(202);
    let current = await waitIdle(app, campaign.id);
    expect(current.status).toBe('playing');
    expect(current.title).toBe('El puerto de prueba');
    expect('secret' in current).toBe(false);

    const secretText = JSON.stringify(current);
    expect(secretText).not.toContain('GANCHO_SECRETO');

    // Hablar y pedir tirada.
    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Miro alrededor.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => {
      current = await view(app, campaign.id);
      return current.turn.pending?.type === 'roll';
    });
    expect(current.turn.pending?.type).toBe('roll');
    const roll = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(roll.status).toBe(202);
    current = await waitIdle(app, campaign.id);
    expect((await messages(app, campaign.id)).some((m) => m.kind === 'gm' && m.text.includes('cofre'))).toBe(true);

    // Aside no pasa por el DJ.
    const beforeAside = app.llm.requests.length;
    const aside = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Beto: voy por las bebidas.',
      aside: true,
    });
    expect(aside.status).toBe(202);
    await waitFor(async () => (await messages(app, campaign.id)).some((m) => m.kind === 'aside'));
    expect(app.llm.requests.length).toBe(beforeAside);

    // Combate.
    const fight = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Busco pelea.',
      aside: false,
    });
    expect(fight.status).toBe(202);
    current = await waitIdle(app, campaign.id);
    expect(current.scene.kind).toBe('combat');
    expect(current.scene.adversaries).toHaveLength(1);
    const foe = current.scene.adversaries[0]!;
    expect('hp' in foe).toBe(false);
    expect('hpMax' in foe).toBe(false);
    expect('stress' in foe).toBe(false);

    // El adversario ataca y Kael se defiende.
    app.db.tx(() => {
      const doc = app.db.getCampaign(campaign.id)!;
      doc.fear = 3;
      app.db.saveCampaign(doc);
    });
    const provoke = await post(app, `/campaigns/${campaign.id}/say`, 'tok-beto', {
      text: 'Cuidado, ahí viene.',
      aside: false,
    });
    expect(provoke.status).toBe(202);
    await waitFor(async () => {
      current = await view(app, campaign.id);
      return current.turn.pending?.type === 'damage';
    });
    const pendingDamage = current.turn.pending!;
    expect(pendingDamage.type).toBe('damage');
    if (pendingDamage.type === 'damage') {
      const option = pendingDamage.options[0];
      const defend = await post(app, `/campaigns/${campaign.id}/defend`, 'tok-ana', {
        options: option ? { [option.id]: option.max } : {},
      });
      expect(defend.status).toBe(202);
    }
    current = await waitIdle(app, campaign.id);

    // Ataque de Kael y tirada.
    const attack = await post(app, `/campaigns/${campaign.id}/attack`, 'tok-ana', {
      weaponId: null,
      targets: [foe.id],
    });
    expect(attack.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'roll');
    const attackRoll = await post(app, `/campaigns/${campaign.id}/roll`, 'tok-ana', {
      experiences: [],
      adv: 0,
      dis: 0,
    });
    expect(attackRoll.status).toBe(202);
    current = await waitIdle(app, campaign.id);
    expect((await messages(app, campaign.id)).some((m) => m.kind === 'roll')).toBe(true);

    // Descanso corto con los dos personajes.
    const rest = await post(app, `/campaigns/${campaign.id}/rest`, 'tok-ana', { rest: 'short' });
    expect(rest.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.pending?.type === 'rest');
    const movesAna = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-ana', {
      moves: [{ move: 'prepare' }],
    });
    expect(movesAna.status).toBe(202);
    const movesBeto = await post(app, `/campaigns/${campaign.id}/rest/moves`, 'tok-beto', {
      moves: [{ move: 'prepare' }],
    });
    expect(movesBeto.status).toBe(202);
    current = await waitIdle(app, campaign.id);

    // Subir nivel al grupo.
    const level = await post(app, `/campaigns/${campaign.id}/level`, 'tok-ana');
    expect(level.status).toBe(200);
    await waitIdle(app, campaign.id);
    const afterLevel = await view(app, campaign.id);
    expect(afterLevel.characters.every((entry) => entry.character.levelsPending === 1)).toBe(true);

    // Deshacer la última jugada (say + respuesta del DJ).
    const sayUndo = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Lo siento.',
      aside: false,
    });
    expect(sayUndo.status).toBe(202);
    await waitIdle(app, campaign.id);
    expect((await messages(app, campaign.id)).some((m) => m.text === 'Lo siento.')).toBe(true);
    const undo = await post(app, `/campaigns/${campaign.id}/undo`, 'tok-ana');
    expect(undo.status).toBe(202);
    const afterUndo = await messages(app, campaign.id);
    expect(afterUndo.some((m) => m.text === 'Lo siento.')).toBe(false);
    const undoView = await view(app, campaign.id);
    expect(undoView.characters.every((entry) => entry.character.levelsPending === 1)).toBe(true);

    // El miembro que no pertenece no ve nada.
    const outsider = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
      headers: authHeaders('tok-malo'),
    });
    expect(outsider.status).toBe(401);
  });

  test('dos jugadas a la vez: la segunda recibe 409 y el estado no se pisa', async () => {
    const app = makeJuegoApp({
      steps: [
        call('entregar_plan', { titulo: 'Prueba', gancho: 'x', mundo: 'm', situacion: 's', frentes: ['f'], secretos: ['s'], pnj: ['p'], lugares: ['l'], escena_inicial: 'y', tono: 't' }),
        { text: 'Inicio.' },
        { text: 'Respuesta lenta.', delay: 80 },
        { text: 'Otra respuesta.' },
      ],
    });
    apps.push(app);
    const campaign = await createCampaign(app.app, 'tok-ana');
    const char = await createCharacter(app.app, 'tok-ana', 'Kael');
    await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', { characterId: char.id });
    await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
    await waitIdle(app, campaign.id);
    const [a, b] = await Promise.all([
      post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', { text: 'Primera.', aside: false }),
      post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', { text: 'Segunda.', aside: false }),
    ]);
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    const busy = a.status === 409 ? a : b;
    expect(await busy.json()).toEqual({ error: 'El DJ está narrando; espera un momento.' });
    await waitIdle(app, campaign.id);
    const list = await messages(app, campaign.id);
    const players = list.filter((m) => m.kind === 'player');
    expect(players).toHaveLength(1);
  });
});
