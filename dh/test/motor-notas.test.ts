import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView } from '../src/shared/types.ts';
import { RUTA_MOTOR } from '../src/shared/ruta.ts';
import { notasGrupoBlock } from '../src/gm/context.ts';
import { publicNotes } from '../src/server/historia.ts';
import {
  authHeaders,
  createCampaign,
  createCharacter,
  fakeGame,
  makeTestApp,
} from './servidor-fixture.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const motor = (path: string) => `${RUTA_MOTOR}${path}`;
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

function call(name: string, args: Record<string, unknown>) {
  return { calls: [{ name, arguments: JSON.stringify(args) }] };
}

async function join(app: Parameters<typeof createCampaign>[0], token: string, code: string) {
  const response = await app.request('/dh/api/join', {
    method: 'POST',
    headers: json(token),
    body: JSON.stringify({ code }),
  });
  expect(response.status).toBe(200);
}

describe('notas y chat del motor', () => {
  test('nota sugerida se aprueba, permisos y textos en español; allocateSeq usa MAX(seq)+1', async () => {
    const { app } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'Notas');
    await join(app, 'tok-beto', campaign.code);

    const suggested = await app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ visibility: 'public', title: 'Sugerencia', body: 'Lo dijo Beto.' }),
    });
    expect(suggested.status).toBe(200);
    const suggestion = (await suggested.json()).note;
    expect(suggestion).toMatchObject({ status: 'pending', visibility: 'public', seq: 1 });

    const visibleToBeto = await (
      await app.request(motor(`/campaigns/${campaign.id}/notes`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(visibleToBeto.notes.some((note: { id: string }) => note.id === suggestion.id)).toBe(true);
    const visibleToAna = await (
      await app.request(motor(`/campaigns/${campaign.id}/notes`), {
        headers: authHeaders('tok-ana'),
      })
    ).json();
    expect(visibleToAna.notes.some((note: { id: string }) => note.id === suggestion.id)).toBe(true);

    const selfApprove = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${suggestion.id}`),
      {
        method: 'PATCH',
        headers: json('tok-beto'),
        body: JSON.stringify({ status: 'active' }),
      },
    );
    expect(selfApprove.status).toBe(403);
    expect((await selfApprove.json()).error).toBe(
      'Solo el líder del grupo puede aprobar sugerencias.',
    );

    const approved = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${suggestion.id}`),
      {
        method: 'PATCH',
        headers: json('tok-ana'),
        body: JSON.stringify({ status: 'active' }),
      },
    );
    expect(approved.status).toBe(200);
    expect((await approved.json()).note.status).toBe('active');

    const editByBeto = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${suggestion.id}`),
      {
        method: 'PATCH',
        headers: json('tok-beto'),
        body: JSON.stringify({ body: 'Editado por su autor.' }),
      },
    );
    expect(editByBeto.status).toBe(200);
    const pinByBeto = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${suggestion.id}`),
      {
        method: 'PATCH',
        headers: json('tok-beto'),
        body: JSON.stringify({ pinned: true }),
      },
    );
    expect(pinByBeto.status).toBe(403);
    expect((await pinByBeto.json()).error).toBe(
      'Solo el líder del grupo puede fijar las notas del grupo.',
    );
    const pinByAna = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${suggestion.id}`),
      {
        method: 'PATCH',
        headers: json('tok-ana'),
        body: JSON.stringify({ pinned: true }),
      },
    );
    expect(pinByAna.status).toBe(200);

    const anaNote = await app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'public', title: 'De Ana', body: 'Directa.' }),
    });
    const anaNoteBody = (await anaNote.json()).note;
    expect(anaNoteBody.status).toBe('active');
    const editOther = await app.request(
      motor(`/campaigns/${campaign.id}/notes/${anaNoteBody.id}`),
      {
        method: 'PATCH',
        headers: json('tok-beto'),
        body: JSON.stringify({ body: 'No debería.' }),
      },
    );
    expect(editOther.status).toBe(403);
    expect((await editOther.json()).error).toBe('Solo el autor puede editar esta nota.');

    const listed = await (
      await app.request(motor(`/campaigns/${campaign.id}/notes`), {
        headers: authHeaders('tok-ana'),
      })
    ).json();
    expect(listed.notes[0].id).toBe(suggestion.id);
    expect(listed.notes[0].pinned).toBe(true);

    // allocateSeq sale de MAX(seq)+1, no de un contador aparte.
    const temporary = await app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'public', title: 'Temporal', body: 'Va y viene.' }),
    });
    const temporaryNote = (await temporary.json()).note;
    expect(temporaryNote.seq).toBe(3);
    await app.request(motor(`/campaigns/${campaign.id}/notes/${temporaryNote.id}`), {
      method: 'DELETE',
      headers: authHeaders('tok-ana'),
    });
    const afterDelete = await app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'public', title: 'Nueva', body: 'Reusa el hueco.' }),
    });
    expect((await afterDelete.json()).note.seq).toBe(3);

  });

  test('nota privada no la ven otros ni el DJ; las públicas van a systemPrompt', async () => {
    const app = makeJuegoApp({
      steps: [
        call('entregar_plan', {
          titulo: 'Prueba',
          gancho: 'g',
          mundo: 'm',
          situacion: 's',
          frentes: ['f'],
          secretos: ['s'],
          pnj: ['p'],
          lugares: ['l'],
          escena_inicial: 'e',
          tono: 't',
        }),
        { text: 'Inicio.' },
        { text: 'Respuesta.' },
        { text: 'Sugerencia.' },
      ],
    });
    cleanups.push(app.cleanup);
    const campaign = await createCampaign(app.app, 'tok-ana', 'Privadas');
    await join(app.app, 'tok-beto', campaign.code);
    const kael = await createCharacter(app.app, 'tok-ana', 'Kael');
    const nima = await createCharacter(app.app, 'tok-beto', 'Nima');
    for (const [token, characterId] of [
      ['tok-ana', kael.id],
      ['tok-beto', nima.id],
    ] as const) {
      const seat = await app.app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: json(token),
        body: JSON.stringify({ characterId }),
      });
      expect(seat.status).toBe(200);
    }
    const started = await app.app.request(`/dh/api/campaigns/${campaign.id}/start`, {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(started.status).toBe(202);
    await waitFor(async () => {
      const response = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
        headers: authHeaders('tok-ana'),
      });
      const view = (await response.json()) as CampaignView;
      return view.status === 'playing' && view.turn.status === 'idle';
    });

    const betoPrivate = await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ visibility: 'private', title: 'Privada', body: 'PRIVADA_BETO' }),
    });
    expect(betoPrivate.status).toBe(200);
    const anaPrivate = await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'private', title: 'Mía', body: 'PRIVADA_ANA' }),
    });
    expect(anaPrivate.status).toBe(200);

    const notesForAna = await (
      await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
        headers: authHeaders('tok-ana'),
      })
    ).json();
    expect(JSON.stringify(notesForAna)).not.toContain('PRIVADA_BETO');
    const notesForBeto = await (
      await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(JSON.stringify(notesForBeto)).not.toContain('PRIVADA_ANA');

    const publicNote = await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'public', title: 'Clave', body: 'PUBLICA_CLAVE' }),
    });
    const target = (await publicNote.json()).note;
    await app.app.request(motor(`/campaigns/${campaign.id}/notes/${target.id}`), {
      method: 'PATCH',
      headers: json('tok-ana'),
      body: JSON.stringify({ pinned: true }),
    });
    for (let index = 1; index <= 13; index += 1) {
      const filler = await app.app.request(motor(`/campaigns/${campaign.id}/notes`), {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({
          visibility: 'public',
          title: `Relleno ${index}`,
          body: `CUERPO_${index}_${'x'.repeat(140)}`,
        }),
      });
      expect(filler.status).toBe(200);
    }

    const chat = await app.app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ kind: 'dm', memberUserIds: ['7'] }),
    });
    const thread = (await chat.json()).thread;
    await app.app.request(
      motor(`/campaigns/${campaign.id}/side-chat/${thread.id}/messages`),
      {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ content: 'CHAT_SECRETO' }),
      },
    );

    const before = app.llm.requests.length;
    const say = await app.app.request(`/dh/api/campaigns/${campaign.id}/say`, {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ text: 'Miro el faro.', aside: false }),
    });
    expect(say.status).toBe(202);
    await waitFor(() => app.llm.requests.length > before);
    await waitFor(async () => {
      const response = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
        headers: authHeaders('tok-ana'),
      });
      const view = (await response.json()) as CampaignView;
      return view.turn.status === 'idle';
    });
    const requests = app.llm.requests.slice(before);
    const systems = requests
      .flatMap((request) => request.messages)
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .filter((content) => content.includes('Notas del grupo'));
    expect(systems.length).toBeGreaterThan(0);
    const prompt = systems.join('\n');
    expect(prompt).toContain('PUBLICA_CLAVE');
    expect(prompt).not.toContain('PRIVADA_BETO');
    expect(prompt).not.toContain('PRIVADA_ANA');
    expect(prompt).not.toContain('CHAT_SECRETO');
    const start = prompt.indexOf('Notas del grupo');
    const end = prompt.indexOf('# Lo que ha pasado', start);
    const block = prompt.slice(start, end > start ? end : undefined).trim();
    expect(block.length).toBeLessThanOrEqual(1200);
    expect(block.split('\n').filter((line) => line.startsWith('- ')).length).toBeLessThanOrEqual(12);
    expect(block.split('\n')[1]).toContain('[fijada]');
    expect(block).toContain('PUBLICA_CLAVE');

    // Ninguna otra ruta devuelve la nota privada de Beto ni el chat.
    const otherRoutes = [
      `/campaigns/${campaign.id}/overworld`,
      `/campaigns/${campaign.id}/places`,
      `/campaigns/${campaign.id}/chapters`,
      `/campaigns/${campaign.id}/codex`,
      `/campaigns/${campaign.id}/quests`,
      `/campaigns/${campaign.id}/dm/clocks`,
      `/campaigns/${campaign.id}/timeline`,
      `/campaigns/${campaign.id}/facts`,
      `/campaigns/${campaign.id}/relationships`,
      `/campaigns/${campaign.id}/pact`,
      `/campaigns/${campaign.id}/news`,
      `/campaigns/${campaign.id}/notes`,
      `/campaigns/${campaign.id}/side-chat`,
    ];
    let dump = '';
    for (const route of otherRoutes) {
      const response = await app.app.request(motor(route), {
        headers: authHeaders('tok-ana'),
      });
      expect(response.status, route).toBe(200);
      dump += await response.text();
    }
    expect(dump).not.toContain('PRIVADA_BETO');
    expect(dump).not.toContain('CHAT_SECRETO');

    // La misma selección que recibe el DJ respeta el tope y las fijadas primero.
    const pub = publicNotes(app.db, campaign.id);
    expect(pub[0]!.id).toBe(target.id);
    const direct = notasGrupoBlock(pub);
    expect(direct.length).toBeLessThanOrEqual(1200);
    const lines = direct.split('\n').filter((line) => line.startsWith('- '));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(12);
    const synthetic = Array.from({ length: 15 }, (_, index) => ({
      pinned: index === 14,
      title: `N${index}`,
      body: 'corto',
    }));
    const capped = notasGrupoBlock(synthetic);
    const cappedLines = capped.split('\n').filter((line) => line.startsWith('- '));
    expect(cappedLines).toHaveLength(12);
    expect(cappedLines[0]).toContain('N14');
    expect(cappedLines[0]).toContain('[fijada]');
  });

  test('chat de dos y de grupo con no leídos, ajeno al hilo 404 y evento side sin contenido', async () => {
    const game = fakeGame();
    game.users.set('tok-caro', {
      id: '99',
      username: 'Caro',
      avatar: null,
      isAdmin: false,
    });
    const { app, live } = makeTestApp({ game });
    cleanups.push(() => live.close());
    const campaign = await createCampaign(app, 'tok-ana', 'Chat');
    await join(app, 'tok-beto', campaign.code);
    await join(app, 'tok-caro', campaign.code);

    const events: string[] = [];
    const unsubscribe = live.subscribe(campaign.id, '42', (event) => {
      events.push(JSON.stringify(event));
    });
    cleanups.push(unsubscribe);

    const dmResponse = await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ kind: 'dm', memberUserIds: ['7'] }),
    });
    expect(dmResponse.status).toBe(201);
    const dm = (await dmResponse.json()).thread;
    expect(dm.kind).toBe('dm');
    expect([...dm.memberUserIds].sort()).toEqual(['42', '7']);

    const sendDm = await app.request(
      motor(`/campaigns/${campaign.id}/side-chat/${dm.id}/messages`),
      {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ content: 'DM_SECRETO' }),
      },
    );
    expect(sendDm.status).toBe(201);
    expect((await sendDm.json()).message).toMatchObject({ seq: 1, content: 'DM_SECRETO' });

    const threadsForAna = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-ana'),
      })
    ).json();
    expect(threadsForAna.threads.find((thread: { id: string }) => thread.id === dm.id).unread).toBe(0);
    const threadsForBeto = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(threadsForBeto.threads.find((thread: { id: string }) => thread.id === dm.id).unread).toBe(1);
    const threadsForCaro = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-caro'),
      })
    ).json();
    expect(threadsForCaro.threads.some((thread: { id: string }) => thread.id === dm.id)).toBe(false);

    expect(
      (await app.request(motor(`/campaigns/${campaign.id}/side-chat/${dm.id}/messages`), {
        headers: authHeaders('tok-caro'),
      })).status,
    ).toBe(404);
    expect(
      (await app.request(motor(`/campaigns/${campaign.id}/side-chat/${dm.id}/messages`), {
        method: 'POST',
        headers: json('tok-caro'),
        body: JSON.stringify({ content: 'No entro.' }),
      })).status,
    ).toBe(404);

    const messages = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat/${dm.id}/messages`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(messages.messages.map((message: { content: string }) => message.content)).toEqual([
      'DM_SECRETO',
    ]);
    await app.request(motor(`/campaigns/${campaign.id}/side-chat/${dm.id}/read`), {
      method: 'POST',
      headers: json('tok-beto'),
      body: JSON.stringify({ lastSeq: 1 }),
    });
    const readThreads = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(readThreads.threads.find((thread: { id: string }) => thread.id === dm.id).unread).toBe(0);

    const groupResponse = await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ kind: 'group', memberUserIds: ['7', '99'], title: 'Grupo' }),
    });
    expect(groupResponse.status).toBe(201);
    const group = (await groupResponse.json()).thread;
    expect(group.kind).toBe('group');
    expect(group.title).toBe('Grupo');
    expect([...group.memberUserIds].sort()).toEqual(['42', '7', '99']);
    const sendGroup = await app.request(
      motor(`/campaigns/${campaign.id}/side-chat/${group.id}/messages`),
      {
        method: 'POST',
        headers: json('tok-ana'),
        body: JSON.stringify({ content: 'GRUPO_SECRETO' }),
      },
    );
    expect(sendGroup.status).toBe(201);
    for (const token of ['tok-beto', 'tok-caro']) {
      const list = await (
        await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
          headers: authHeaders(token),
        })
      ).json();
      expect(list.threads.find((thread: { id: string }) => thread.id === group.id).unread).toBe(1);
    }
    await app.request(motor(`/campaigns/${campaign.id}/side-chat/${group.id}/read`), {
      method: 'POST',
      headers: json('tok-caro'),
      body: JSON.stringify({ lastSeq: 1 }),
    });
    const caroThreads = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-caro'),
      })
    ).json();
    expect(caroThreads.threads.find((thread: { id: string }) => thread.id === group.id).unread).toBe(0);
    const betoThreads = await (
      await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
        headers: authHeaders('tok-beto'),
      })
    ).json();
    expect(betoThreads.threads.find((thread: { id: string }) => thread.id === group.id).unread).toBe(1);

    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event).toBe(JSON.stringify({ type: 'side' }));
    }
    expect(events.join('\n')).not.toContain('DM_SECRETO');
    expect(events.join('\n')).not.toContain('GRUPO_SECRETO');
  });
});
