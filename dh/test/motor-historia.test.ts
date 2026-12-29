import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test } from 'vitest';
import type { JournalEntry, Message } from '../src/shared/types.ts';
import { NOMBRE_TRATO } from '../src/shared/trato.ts';
import { RUTA_MOTOR } from '../src/shared/ruta.ts';
import { fnv1a, generateOverworldTerrain } from '@/lib/overworld/logic';
import { openDatabase } from '../src/server/db.ts';
import {
  authHeaders,
  createCampaign,
  createCharacter,
  makeTestApp,
} from './servidor-fixture.ts';

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const motor = (path: string) => `${RUTA_MOTOR}${path}`;
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

function entry(partial: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'kind' | 'title'>): JournalEntry {
  return {
    text: '',
    state: '',
    knownBy: '',
    secret: false,
    portrait: null,
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...partial,
  };
}

async function getMotor(app: ReturnType<typeof makeTestApp>['app'], path: string, token = 'tok-ana') {
  return app.request(motor(path), { headers: authHeaders(token) });
}

async function setup() {
  const t = makeTestApp();
  const campaign = await createCampaign(t.app, 'tok-ana', 'Historia');
  const join = await t.app.request('/dh/api/join', {
    method: 'POST',
    headers: json('tok-beto'),
    body: JSON.stringify({ code: campaign.code }),
  });
  expect(join.status).toBe(200);
  const kael = await createCharacter(t.app, 'tok-ana', 'Kael');
  const nima = await createCharacter(t.app, 'tok-beto', 'Nima');
  for (const [token, characterId] of [
    ['tok-ana', kael.id],
    ['tok-beto', nima.id],
  ] as const) {
    const seat = await t.app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: json(token),
      body: JSON.stringify({ characterId }),
    });
    expect(seat.status).toBe(200);
  }
  return { ...t, campaign, kael, nima };
}

describe('historia del motor', () => {
  test('formas de los paneles, permisos (401 sin sesión, 404 no miembro) y 404 JSON', async () => {
    const { app, campaign } = await setup();
    const other = await createCampaign(app, 'tok-ana', 'Ajena');

    const pathOf = (id: string) => [
      `/campaigns/${id}/overworld`,
      `/campaigns/${id}/places`,
      `/campaigns/${id}/chapters`,
      `/campaigns/${id}/codex`,
      `/campaigns/${id}/quests`,
      `/campaigns/${id}/dm/clocks`,
      `/campaigns/${id}/timeline`,
      `/campaigns/${id}/facts`,
      `/campaigns/${id}/relationships`,
      `/campaigns/${id}/pact`,
      `/campaigns/${id}/news`,
      `/campaigns/${id}/notes`,
      `/campaigns/${id}/side-chat`,
    ];
    const paths = pathOf(campaign.id);
    for (const path of paths) {
      expect((await app.request(motor(path))).status, path).toBe(401);
    }
    for (const path of pathOf(other.id)) {
      expect((await getMotor(app, path, 'tok-beto')).status, path).toBe(404);
    }

    expect(await (await getMotor(app, paths[2]!)).json()).toMatchObject({
      chapters: [{ index: 1, title: '', status: 'open', highlights: [] }],
      acts: [],
      rewindableChapters: [],
    });
    expect(await (await getMotor(app, paths[1]!)).json()).toEqual({
      places: [],
      factions: [],
      characters: [],
      canChange: false,
    });
    expect(await (await getMotor(app, paths[5]!)).json()).toEqual({
      clocks: [],
      attach: { faction: [], quest: [], place: [] },
    });
    expect(await (await getMotor(app, paths[9]!)).json()).toEqual({ pacts: [], all: [] });
    expect(await (await getMotor(app, paths[10]!)).json()).toEqual({ items: [], canShare: false });
    expect((await getMotor(app, `/campaigns/${other.id}/overworld`, 'tok-beto')).status).toBe(404);
    expect((await getMotor(app, `/campaigns/${other.id}/nope`)).status).toBe(404);
    const wrongMethod = await app.request(motor(`/campaigns/${campaign.id}/overworld`), {
      method: 'POST',
      headers: authHeaders('tok-ana'),
    });
    expect(wrongMethod.status).toBe(404);
    expect(typeof (await wrongMethod.json()).error).toBe('string');
  });

  test('overworld: solo notas visibles, enlaces por id y contenedor secreto con ancla propia', async () => {
    const { app, db, campaign } = await setup();
    const seed = 4242;
    const params = { seaLevel: 0.5, mountains: 0.5, forests: 0.5, aridity: 0.5, coastline: 0.5, cold: 0.5 };
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.region = {
        seed,
        params,
        hereId: 'p1',
        places: [
          { id: 'p1', at: { x: 5, y: 6 }, insideOf: null, links: ['p2', 'ps', 'p4', 'El Faro'], visited: true },
          { id: 'p2', at: { x: 8, y: 9 }, insideOf: 'p1', links: ['p1'], visited: true },
          { id: 'p3', at: { x: 12, y: 13 }, insideOf: 'ps', links: [], visited: false },
          { id: 'p4', at: { x: 20, y: 21 }, insideOf: null, links: [], visited: false },
          { id: 'ps', at: { x: 30, y: 31 }, insideOf: null, links: [], visited: false },
        ],
      };
      doc.journal = [
        entry({ id: 'p1', kind: 'place', title: 'Costa de Hollowmere', role: 'Costa', seen: [1] }),
        entry({ id: 'p2', kind: 'place', title: 'El Faro', role: 'Faro', seen: [1] }),
        entry({ id: 'p3', kind: 'place', title: 'Cripta', role: 'Cripta', seen: [2] }),
        entry({ id: 'ps', kind: 'place', title: 'Lugar Secreto', secret: true }),
      ];
      db.saveCampaign(doc);
    });

    const body = await (await getMotor(app, `/campaigns/${campaign.id}/overworld`)).json();
    expect(body.map).toMatchObject({
      seed,
      width: 96,
      height: 72,
      pins: [],
      params,
      paths: [],
      labels: [],
      backdropPath: '',
      partyXy: { x: 5, y: 6 },
    });
    expect(body.map.terrain).toBe(generateOverworldTerrain(seed, 96, 72, params));
    expect(body.locations.map((item: { id: string }) => item.id)).toEqual(['p1', 'p2', 'p3']);
    expect(body.locations).toEqual([
      {
        id: 'p1',
        name: 'Costa de Hollowmere',
        visited: true,
        isCurrent: true,
        connections: ['El Faro'],
        parentName: null,
        anchor: { x: 5, y: 6 },
      },
      {
        id: 'p2',
        name: 'El Faro',
        visited: true,
        isCurrent: false,
        connections: ['Costa de Hollowmere'],
        parentName: 'Costa de Hollowmere',
        anchor: null,
      },
      {
        id: 'p3',
        name: 'Cripta',
        visited: false,
        isCurrent: false,
        connections: [],
        parentName: null,
        anchor: { x: 12, y: 13 },
      },
    ]);

    // Sin región: mapa determinista con parámetros por defecto y sin lugares.
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      delete doc.region;
      db.saveCampaign(doc);
    });
    // De antes del mapa: los lugares visibles salen ya puestos, igual cada vez, y leer no guarda nada.
    const vieja = await (await getMotor(app, `/campaigns/${campaign.id}/overworld`)).json();
    const otraVez = await (await getMotor(app, `/campaigns/${campaign.id}/overworld`)).json();
    const expectedSeed = fnv1a(`region:${campaign.id}`);
    const visibles = db.getCampaign(campaign.id)!.journal.filter((nota) => nota.kind === 'place' && !nota.secret);
    expect(vieja.locations.map((lugar: { id: string }) => lugar.id).sort()).toEqual(visibles.map((nota) => nota.id).sort());
    expect(otraVez).toEqual(vieja);
    expect(db.getCampaign(campaign.id)!.region).toBeUndefined();
    expect(vieja.map).toMatchObject({
      seed: expectedSeed,
      width: 96,
      height: 72,
      partyXy: null,
      pins: [],
      paths: [],
      labels: [],
      backdropPath: '',
      params: { seaLevel: 0.5, mountains: 0.5, forests: 0.5, aridity: 0.5, coastline: 0.5, cold: 0.5 },
    });
    expect(vieja.map.terrain).toBe(
      generateOverworldTerrain(expectedSeed, 96, 72, vieja.map.params),
    );
  });

  test('códice con trato del personaje que pregunta, misiones, hechos y relaciones', async () => {
    const { app, db, campaign, kael, nima } = await setup();
    const externo = await createCharacter(app, 'tok-ana', 'Externa');
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.chapter = { number: 3, title: '' };
      doc.chapters = [
        { number: 1, title: 'Uno', summary: 'Resumen uno.', moments: ['Momento A'], closedAt: '2024-01-10T00:00:00.000Z' },
        { number: 2, title: 'Dos', summary: 'Resumen dos.', moments: ['Momento B'], closedAt: '2024-02-10T00:00:00.000Z' },
      ];
      doc.region = {
        seed: 1,
        params: { seaLevel: 0.5, mountains: 0.5, forests: 0.5, aridity: 0.5, coastline: 0.5, cold: 0.5 },
        hereId: 'p1',
        places: [
          { id: 'p1', at: { x: 1, y: 1 }, insideOf: null, links: ['p2', 'p3', 'El Faro'], visited: true },
          { id: 'p2', at: { x: 2, y: 2 }, insideOf: 'p1', links: ['p1'], visited: true },
          { id: 'p3', at: { x: 3, y: 3 }, insideOf: null, links: ['p1'], visited: false },
        ],
      };
      doc.journal = [
        entry({
          id: 'n1',
          kind: 'npc',
          title: 'Marta',
          text: 'Primer párrafo.\n\nSegundo párrafo.',
          hidden: 'NO_SALE_HIDDEN',
          role: 'Herrera',
          placeId: 'p1',
          seen: [2, 1],
          portrait: '/img/marta.png',
          bonds: [
            { characterId: nima.id, tier: 'friendly', why: 'Le cayó bien', history: [{ tier: 'neutral', why: 'Se conocieron', chapter: 1, at: 'a' }, { tier: 'friendly', why: 'Le cayó bien', chapter: 2, at: 'b' }] },
            { characterId: kael.id, tier: 'devoted', why: 'La salvó', history: [{ tier: 'cordial', why: 'Hablaron', chapter: 1, at: 'a' }, { tier: 'devoted', why: 'La salvó', chapter: 2, at: 'b' }] },
            { characterId: externo.id, tier: 'neutral', why: 'Nada', history: [] },
          ],
        }),
        entry({ id: 'p1', kind: 'place', title: 'Costa', text: 'Pueblo costero.', role: 'Costa', seen: [1] }),
        entry({ id: 'p2', kind: 'place', title: 'El Faro', text: 'Torre.', role: 'Faro', seen: [2] }),
        entry({ id: 'p3', kind: 'place', title: 'Sendero', text: 'Camino.', role: 'Sendero', seen: [2] }),
        entry({ id: 'ns', kind: 'npc', title: 'Secreto', text: 'NO_SALE', secret: true }),
        entry({
          id: 'q1',
          kind: 'quest',
          title: 'Buscar',
          text: 'Texto de misión',
          state: 'open',
          goals: [{ id: 'g1', text: 'Paso uno', done: true }],
        }),
        entry({
          id: 'q2',
          kind: 'quest',
          title: 'Terminada',
          text: 'Texto final',
          state: 'done',
        }),
        entry({
          id: 'q3',
          kind: 'quest',
          title: 'Fallida',
          text: 'Texto fallido',
          state: 'failed',
        }),
        entry({ id: 'f1', kind: 'fact', title: 'Hecho', text: 'Algo pasó.', knownBy: 'Ana y Beto' }),
        entry({ id: 'f2', kind: 'fact', title: 'Silencioso', text: 'Nada más.' }),
      ];
      db.saveCampaign(doc);
    });

    const codexAna = await (await getMotor(app, `/campaigns/${campaign.id}/codex`)).json();
    expect(codexAna).toMatchObject({ unit: 'chapter', curates: false });
    expect(codexAna.entries.map((item: { id: string }) => item.id)).toContain('n1');
    expect(codexAna.entries.some((item: { id: string }) => item.id === 'ns')).toBe(false);
    const martaAna = codexAna.entries.find((item: { id: string }) => item.id === 'n1');
    expect(martaAna).toMatchObject({
      kind: 'person',
      name: 'Marta',
      picture: '/img/marta.png',
      subtitle: 'Herrera',
      lastPlace: 'Costa',
      bond: 'devoted',
      seen: { count: 2, numbers: [1, 2], first: { number: 1 }, last: { number: 2 } },
    });
    expect(
      codexAna.entries.every((item: { picture: string }) => item.picture.length > 0),
    ).toBe(true);
    expect(
      codexAna.entries.find((item: { id: string }) => item.id === 'p1').picture,
    ).toMatch(/^\/assets\/placeholders\//);
    expect(
      codexAna.entries.find((item: { id: string }) => item.id === 'p2').subtitle,
    ).toBe('Costa');
    expect(
      codexAna.entries.find((item: { id: string }) => item.id === 'p1').subtitle,
    ).toBe('');
    const codexBeto = await (await getMotor(app, `/campaigns/${campaign.id}/codex`, 'tok-beto')).json();
    expect(codexBeto.entries.find((item: { id: string }) => item.id === 'n1').bond).toBe('friendly');

    const detail = await (await getMotor(app, `/campaigns/${campaign.id}/codex/person/n1`)).json();
    expect(detail.entry).toMatchObject({
      id: 'n1',
      bond: 'devoted',
      unit: 'chapter',
      places: [{ kind: 'place', id: 'p1', name: 'Costa' }],
    });
    expect(detail.entry.facts.map((item: { text: string }) => item.text)).toEqual([
      'Primer párrafo.',
      'Segundo párrafo.',
    ]);
    expect(detail.entry.bonds).toEqual([
      { characterName: 'Nima', tier: 'friendly', romance: 'none', status: 'active' },
      { characterName: 'Kael', tier: 'devoted', romance: 'none', status: 'active' },
      { characterName: externo.id, tier: 'neutral', romance: 'none', status: 'active' },
    ]);
    expect(JSON.stringify(detail)).not.toContain('Externa');
    expect(JSON.stringify(detail)).not.toContain('NO_SALE_HIDDEN');

    const placeDetail = await (await getMotor(app, `/campaigns/${campaign.id}/codex/place/p1`)).json();
    expect(placeDetail.entry.places).toEqual([{ kind: 'place', id: 'p2', name: 'El Faro' }]);
    expect(placeDetail.entry.subtitle).toBe('');
    expect(placeDetail.entry.picture).toMatch(/^\/assets\/placeholders\//);
    expect(placeDetail.entry.people).toEqual([{ kind: 'person', id: 'n1', name: 'Marta' }]);
    const childDetail = await (await getMotor(app, `/campaigns/${campaign.id}/codex/place/p2`)).json();
    expect(childDetail.entry.subtitle).toBe('Costa');
    expect(childDetail.entry.partOf).toEqual({ kind: 'place', id: 'p1', name: 'Costa' });
    expect((await getMotor(app, `/campaigns/${campaign.id}/codex/person/ns`)).status).toBe(404);

    const quests = await (await getMotor(app, `/campaigns/${campaign.id}/quests`)).json();
    expect(quests.quests).toEqual([
      expect.objectContaining({
        id: 'q1',
        status: 'active',
        objectives: [{ id: 'g1', text: 'Paso uno', done: true }],
      }),
      expect.objectContaining({
        id: 'q2',
        status: 'done',
        objectives: [{ id: 'q2:text', text: 'Texto final', done: true }],
      }),
      expect.objectContaining({
        id: 'q3',
        status: 'failed',
        objectives: [{ id: 'q3:text', text: 'Texto fallido', done: false }],
      }),
    ]);

    const facts = await (await getMotor(app, `/campaigns/${campaign.id}/facts`)).json();
    expect(facts.facts).toEqual([
      expect.objectContaining({
        id: 'f1',
        category: 'world',
        subject: 'Hecho',
        fact: 'Algo pasó. Lo saben: Ana y Beto.',
        knownBy: 'party',
        pinned: false,
        status: 'active',
      }),
      expect.objectContaining({
        id: 'f2',
        category: 'world',
        subject: 'Silencioso',
        fact: 'Nada más.',
        knownBy: 'party',
      }),
    ]);

    const rel = await (await getMotor(app, `/campaigns/${campaign.id}/relationships`)).json();
    expect(rel).toMatchObject({ enabled: true, romanceEnabled: false, advances: false, pacts: false });
    const kaelRel = rel.relationships.find((item: { characterId: string }) => item.characterId === kael.id);
    expect(kaelRel).toMatchObject({
      characterName: 'Kael',
      subjectName: 'Marta',
      subjectKind: 'npc',
      tier: 'devoted',
      tierLabel: NOMBRE_TRATO.devoted,
      history: ['Hablaron', 'La salvó'],
    });
    const nimaRel = rel.relationships.find((item: { characterId: string }) => item.characterId === nima.id);
    expect(nimaRel.tierLabel).toBe(NOMBRE_TRATO.friendly);
    const externalRel = rel.relationships.find((item: { characterId: string }) => item.characterId === externo.id);
    expect(externalRel.characterName).toBe(externo.id);
  });

  test('cronología: capítulo abierto al inicio, primera aparición y orden cronológico', async () => {
    const { app, db, campaign } = await setup();
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.chapter = { number: 3, title: 'Tres' };
      doc.chapters = [
        { number: 1, title: 'Uno', summary: 'S1', moments: [], closedAt: '2024-01-10T00:00:00.000Z' },
        { number: 2, title: 'Dos', summary: 'S2', moments: [], closedAt: '2024-02-10T00:00:00.000Z' },
      ];
      doc.journal = [
        entry({
          id: 'p1',
          kind: 'place',
          title: 'Costa de Hollowmere',
          text: 'El faro gime…',
          createdAt: '2024-01-03T10:00:00.000Z',
          updatedAt: '2024-01-03T10:00:00.000Z',
          seen: [2, 1],
        }),
        entry({
          id: 'n1',
          kind: 'npc',
          title: 'Marta',
          role: 'Herrera',
          text: 'Atiende el faro.',
          createdAt: '2024-01-05T10:00:00.000Z',
          updatedAt: '2024-01-05T10:00:00.000Z',
        }),
        entry({
          id: 'q1',
          kind: 'quest',
          title: 'Misión temprana',
          text: 'Ve al faro.',
          state: 'open',
          createdAt: '2024-01-02T10:00:00.000Z',
          updatedAt: '2024-01-02T10:00:00.000Z',
          seen: [2, 1],
        }),
        entry({
          id: 'q2',
          kind: 'quest',
          title: 'Misión de marzo',
          text: 'Más tarde.',
          state: 'open',
          createdAt: '2024-03-05T10:00:00.000Z',
          updatedAt: '2024-03-05T10:00:00.000Z',
        }),
      ];
      db.saveCampaign(doc);
      const messages: Message[] = [
        {
          id: 's1',
          seq: 1,
          kind: 'scene',
          userId: null,
          characterId: null,
          text: 'El faro gime…',
          data: { type: 'scene', title: 'El faro', place: 'Costa de Hollowmere', image: null },
          at: '2024-01-04T10:00:00.000Z',
        },
        {
          id: 's2',
          seq: 2,
          kind: 'scene',
          userId: null,
          characterId: null,
          text: 'Llegan las barcas.',
          data: { type: 'scene', title: 'Barcas', place: 'Costa de Hollowmere', image: null },
          at: '2024-03-01T10:00:00.000Z',
        },
      ];
      for (const message of messages) db.insertMessage(campaign.id, message);
    });

    const body = await (await getMotor(app, `/campaigns/${campaign.id}/timeline`)).json();
    expect(body.rows.every((row: { when: string }) => row.when.startsWith('Capítulo '))).toBe(true);
    expect(body.rows.map((row: { title: string }) => row.title)).toEqual([
      'Uno',
      'Misión temprana',
      'Costa de Hollowmere',
      'El faro',
      'Marta',
      'Dos',
      'Tres',
      'Barcas',
      'Misión de marzo',
    ]);
    const chapterOne = body.rows.filter((row: { when: string }) => row.when === 'Capítulo 1');
    expect(chapterOne.map((row: { kind: string }) => row.kind)).toContain('chapter');
    const chapterThree = body.rows.filter((row: { when: string }) => row.when === 'Capítulo 3');
    expect(chapterThree[0]).toMatchObject({
      kind: 'chapter',
      title: 'Tres',
      detail: 'En curso.',
      when: 'Capítulo 3',
    });
    const sceneRow = body.rows.find((row: { id: string }) => row.id === 'scene-s1');
    expect(sceneRow.detail).toBe('Costa de Hollowmere. El faro gime…');
    expect(body.rows.some((row: { detail: string }) => row.detail.includes(' — '))).toBe(false);
    const placeRow = body.rows.find((row: { id: string }) => row.id === 'place-p1');
    expect(placeRow.when).toBe('Capítulo 1');
  });

  test('ningún texto secreto sale en el JSON de ninguna ruta', async () => {
    const { app, db, campaign } = await setup();
    const secretMarkers = [
      'SECRET_PLACE_ID',
      'SECRETO_LUGAR',
      'SECRETO_LUGAR_TEXTO',
      'SECRETO_PNJ',
      'SECRETO_PNJ_TEXTO',
      'SECRETO_MISION',
      'SECRETO_HECHO',
      'SECRETO_OCULTO',
      'SECRETO_PLAN',
      'SECRETO_RESUMEN',
      'SECRETO_CUENTA',
      'SECRETO_EFECTO',
    ];
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.secret = { plan: 'SECRETO_PLAN', summary: 'SECRETO_RESUMEN', summaryUpTo: 0 };
      doc.region = {
        seed: 7,
        params: { seaLevel: 0.5, mountains: 0.5, forests: 0.5, aridity: 0.5, coastline: 0.5, cold: 0.5 },
        hereId: 'p1',
        places: [
          { id: 'p1', at: { x: 3, y: 4 }, insideOf: null, links: ['SECRET_PLACE_ID'], visited: true },
          { id: 'SECRET_PLACE_ID', at: { x: 9, y: 9 }, insideOf: null, links: [], visited: false },
          { id: 'p2', at: { x: 4, y: 4 }, insideOf: 'SECRET_PLACE_ID', links: [], visited: false },
        ],
      };
      doc.journal = [
        entry({ id: 'p1', kind: 'place', title: 'Puerto', text: 'Público.', seen: [1] }),
        entry({ id: 'SECRET_PLACE_ID', kind: 'place', title: 'SECRETO_LUGAR', text: 'SECRETO_LUGAR_TEXTO', secret: true }),
        entry({ id: 'p2', kind: 'place', title: 'Callejón', text: 'Visible.', seen: [1] }),
        entry({
          id: 'n1',
          kind: 'npc',
          title: 'Marta',
          text: 'Visible.',
          hidden: 'SECRETO_OCULTO',
          placeId: 'SECRET_PLACE_ID',
          seen: [1],
        }),
        entry({ id: 'ns', kind: 'npc', title: 'SECRETO_PNJ', text: 'SECRETO_PNJ_TEXTO', secret: true }),
        entry({ id: 'qs', kind: 'quest', title: 'SECRETO_MISION', text: 'M', state: 'open', secret: true }),
        entry({ id: 'fs', kind: 'fact', title: 'SECRETO_HECHO', text: 'F', secret: true }),
      ];
      doc.countdowns.push({
        id: 'cds',
        name: 'SECRETO_CUENTA',
        now: 1,
        start: 2,
        kind: 'manual',
        loop: false,
        effect: 'SECRETO_EFECTO',
        secret: true,
      });
      db.saveCampaign(doc);
      db.insertMessage(campaign.id, {
        id: 'sc1',
        seq: 1,
        kind: 'scene',
        userId: null,
        characterId: null,
        text: 'Escena pública.',
        data: { type: 'scene', title: 'Puerto', place: 'Muelle', image: null },
        at: '2024-01-02T00:00:00.000Z',
      });
    });

    const note = await app.request(motor(`/campaigns/${campaign.id}/notes`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ visibility: 'public', title: 'Nota pública', body: 'Contenido público.' }),
    });
    expect(note.status).toBe(200);
    const chat = await app.request(motor(`/campaigns/${campaign.id}/side-chat`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ kind: 'dm', memberUserIds: ['7'] }),
    });
    const thread = (await chat.json()).thread;
    await app.request(motor(`/campaigns/${campaign.id}/side-chat/${thread.id}/messages`), {
      method: 'POST',
      headers: json('tok-ana'),
      body: JSON.stringify({ content: 'Chat privado.' }),
    });

    const routes = [
      `/campaigns/${campaign.id}/overworld`,
      `/campaigns/${campaign.id}/places`,
      `/campaigns/${campaign.id}/chapters`,
      `/campaigns/${campaign.id}/codex`,
      `/campaigns/${campaign.id}/codex/person/n1`,
      `/campaigns/${campaign.id}/codex/place/p1`,
      `/campaigns/${campaign.id}/codex/place/p2`,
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
    let all = '';
    for (const route of routes) {
      const response = await getMotor(app, route);
      expect(response.status, route).toBe(200);
      all += await response.text();
    }
    for (const marker of secretMarkers) {
      expect(all, marker).not.toContain(marker);
    }
    const hiddenParent = await (
      await getMotor(app, `/campaigns/${campaign.id}/codex/place/p2`)
    ).json();
    expect(hiddenParent.entry.subtitle).toBe('');
  });

  test('migración desde versión 2 reescribe /dualidad/ en cada tabla', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-motor-migracion-'));
    const file = join(dir, 'mesa.db');
    try {
      const raw = new DatabaseSync(file);
      raw.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO meta(key, value) VALUES('schema_version', '2');
        CREATE TABLE campaigns (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          owner_id TEXT NOT NULL,
          status TEXT NOT NULL,
          doc TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          deleted_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE characters (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          campaign_id TEXT,
          doc TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE messages (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          kind TEXT NOT NULL,
          doc TEXT NOT NULL,
          undone INTEGER NOT NULL DEFAULT 0,
          at TEXT NOT NULL
        );
        CREATE TABLE snapshots (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          seq INTEGER NOT NULL,
          doc TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE TABLE turns (
          campaign_id TEXT PRIMARY KEY,
          doc TEXT NOT NULL
        );
      `);
      const old = '/dualidad/api/portraits/retrato';
      const doc = JSON.stringify({ portrait: old, nested: { other: `${old}-2` } });
      raw.prepare('INSERT INTO campaigns VALUES(?,?,?,?,?,?,NULL,?)').run('c1', 'ABCDEF', '42', 'lobby', doc, 1, 'now');
      raw.prepare('INSERT INTO characters VALUES(?,?,?,?,?)').run('ch1', '42', 'c1', doc, 'now');
      raw.prepare('INSERT INTO messages VALUES(?,?,?,?,?,0,?)').run('m1', 'c1', 1, 'gm', doc, 'now');
      raw.prepare('INSERT INTO snapshots VALUES(?,?,?,?,?,?)').run('s1', 'c1', 'input', 1, doc, 'now');
      raw.prepare('INSERT INTO turns VALUES(?,?)').run('c1', doc);
      raw.close();

      const db = openDatabase(file);
      try {
        expect(db.getMeta('schema_version')).toBe('3');
        for (const [table, column] of [
          ['campaigns', 'doc'],
          ['characters', 'doc'],
          ['messages', 'doc'],
          ['snapshots', 'doc'],
          ['turns', 'doc'],
        ] as const) {
          const value = (db.raw.prepare(`SELECT ${column} AS value FROM ${table} LIMIT 1`).get() as { value: string }).value;
          expect(value, table).toContain('/dh/api/portraits/retrato');
          expect(value, table).toContain('/dh/api/portraits/retrato-2');
          expect(value, table).not.toContain('/dualidad/');
        }
        const tables = (
          db.raw
            .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('campaign_notes','side_threads','side_thread_members','side_messages') ORDER BY name`)
            .all() as Array<{ name: string }>
        ).map((row) => row.name);
        expect(tables).toEqual(['campaign_notes', 'side_messages', 'side_thread_members', 'side_threads']);
      } finally {
        db.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
