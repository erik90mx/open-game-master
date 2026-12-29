import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Hono } from 'hono';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { createTable } from '../src/server/table.ts';
import type { AppContext } from '../src/server/context.ts';
import type { Aviso, Puente } from '../src/server/puente-tipos.ts';
import type { ChatResult, Llm } from '../src/gm/llm.ts';
import type {
  ContentPack,
  Campaign,
  CampaignView,
  CharacterView,
  JournalEntry,
  Message,
} from '../src/shared/types.ts';
import type { Idioma } from '../src/idiomas/idioma.ts';
import { creaTraductor } from '../src/idiomas/servidor.ts';
import { itemsNamed } from '../src/engine/content.ts';
import * as historia from '../src/server/historia.ts';
import { avisarMiembros } from '../src/server/avisos.ts';
import { createApp } from '../src/server/app.ts';
import { loadContent, makeContent } from '../src/server/content.ts';
import { openDatabase } from '../src/server/db.ts';
import { createLive } from '../src/server/live.ts';
import { createContentRoutes } from '../src/server/routes/content.ts';
import { createCharacterRoutes } from '../src/server/routes/characters.ts';
import type { AppEnv } from '../src/server/auth.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  fakeGame,
  makeDraft,
  makeTestApp,
} from './servidor-fixture.ts';

vi.mock('../src/idiomas/servidor.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/idiomas/servidor.ts')>();
  const catalogs: Record<string, { mesa: Record<string, string>; web: Record<string, string> }> = {
    en: {
      mesa: {
        'No encontrado': 'Not found',
        'Necesitas iniciar sesión.': 'You need to sign in.',
        'La partida no existe.': 'The campaign does not exist.',
        'Beto se unió a «Mesa».': 'Beto joined “Mesa”.',
        'Aviso en inglés': 'English notice',
        'Capítulo {0}': 'Chapter {0}',
        'Capítulo 3': 'Chapter 3',
        Escena: 'Scene',
        'En curso.': 'Ongoing.',
        Cumplida: 'Fulfilled',
        'Fracasó': 'Failed',
        '{0} Lo saben: {1}.': '{0} Known by: {1}.',
        'El faro gime…': 'The lighthouse moans…',
        'devoción': 'devotion',
      },
      web: {},
    },
    fr: {
      mesa: {
        'No encontrado': 'Introuvable',
        'Necesitas iniciar sesión.': 'Connecte-toi.',
        'La partida no existe.': 'La partie n’existe pas.',
        'El idioma de la historia se elige antes de empezar.':
          'La langue de l’histoire se choisit avant de commencer.',
        'La partida «Faro» está lista para empezar.':
          'La partie « Faro » est prête à commencer.',
        'Aviso en francés': 'Avis français',
      },
      web: {},
    },
  };
  const hechos = new Map<string, ReturnType<typeof actual.creaTraductor>>();
  return {
    ...actual,
    traductorDe: (idioma: Idioma) => {
      const catalog = catalogs[idioma];
      if (!catalog) return actual.traductorDe(idioma);
      let traductor = hechos.get(idioma);
      if (!traductor) {
        traductor = actual.creaTraductor(idioma, catalog);
        hechos.set(idioma, traductor);
      }
      return traductor;
    },
  };
});

const temporales: string[] = [];
function tempDir(prefix = 'dh-idiomas-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporales.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of temporales.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function feature(id: string, name: string, text: string) {
  return { id, name, nameEn: name, text, form: 'passive' as const, actions: [], effects: [] };
}

function adversary(id: string, index: number) {
  return {
    id,
    name: 'Bear',
    nameEn: 'Bear',
    text: `Bear text ${index}`,
    source: 'core',
    tier: 1,
    type: 'bruiser',
    difficulty: 10,
    major: 5,
    severe: 10,
    hp: 5,
    stress: 2,
    attack: { name: 'Claws', bonus: 0, range: 'melee', damage: { formula: '1d8', types: ['physical'] } },
    experiences: [{ name: ['Keen Senses', 'Sharp Ears', 'Night Sight'][index - 1], value: 2 }],
    resist: { physical: 'none', magical: 'none' },
    motives: 'Eat',
    features: [feature(`af${index}`, 'Roar', `Roar text ${index}`)],
    art: null,
  };
}

function miniPack(): ContentPack {
  const traitMap = { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 };
  const pack = {
    version: 'test',
    classes: [
      {
        id: 'cls',
        name: 'Guardian',
        nameEn: 'Guardian',
        text: 'Class text',
        source: 'core',
        domains: ['blade', 'valor'],
        hp: 5,
        evasion: 10,
        hope: feature('hope', 'Hope', 'Hope text'),
        features: [feature('feat', 'Shield', 'Feature text')],
        subclasses: ['sub'],
        take: [],
        choiceA: [],
        choiceB: [],
        guide: { traits: traitMap, primary: null, secondary: null, armor: null },
        questions: ['Class question?'],
        connections: ['Class link?'],
      },
    ],
    subclasses: [
      {
        id: 'sub',
        name: 'Subclass',
        nameEn: 'Subclass',
        text: 'Sub text',
        source: 'core',
        classId: 'cls',
        cast: null,
        foundation: [feature('subf', 'Sub feature', 'Sub feature text')],
        specialization: [],
        mastery: [],
      },
    ],
    ancestries: [
      {
        id: 'anc',
        name: 'Elf',
        nameEn: 'Elf',
        text: 'Ancestry text',
        source: 'core',
        first: feature('ancf', 'Keen', 'Keen text'),
        second: feature('ancs', 'Grace', 'Grace text'),
      },
    ],
    communities: [
      {
        id: 'com',
        name: 'Wanderer',
        nameEn: 'Wanderer',
        text: 'Community text',
        source: 'core',
        feature: feature('comf', 'Traveler', 'Traveler text'),
      },
    ],
    cards: [
      {
        id: 'card1',
        name: 'Bash',
        nameEn: 'Bash',
        text: 'Card text',
        source: 'core',
        domain: 'blade',
        level: 1,
        recall: 0,
        type: 'ability',
        feature: {
          ...feature('cardf', 'Strike', 'Card feature text'),
          actions: [
            {
              id: 'act1',
              name: 'Hit',
              nameEn: 'Hit',
              kind: 'attack',
              form: 'action',
              costs: [],
              effects: [],
            },
          ],
          effects: [
            {
              id: 'eff1',
              name: 'Advantage',
              nameEn: 'Advantage',
              text: 'Effect text',
              always: true,
              toggle: false,
              statuses: [],
              changes: [{ key: 'advantageOn', op: 'add', value: 'Old advantage' }],
              when: [],
            },
          ],
        },
      },
    ],
    weapons: [
      {
        id: 'wpn',
        name: 'Sword',
        nameEn: 'Sword',
        text: 'Weapon text',
        source: 'core',
        tier: 1,
        secondary: false,
        hands: 1,
        trait: 'strength',
        range: 'melee',
        damage: '1d8',
        types: ['physical'],
        features: [feature('wf', 'Slash', 'Slash text')],
      },
    ],
    armors: [
      {
        id: 'arm',
        name: 'Leather',
        nameEn: 'Leather',
        text: 'Armor text',
        source: 'core',
        tier: 1,
        score: 0,
        major: 0,
        severe: 0,
        features: [],
      },
    ],
    items: [
      {
        id: 'item',
        name: 'Potion',
        nameEn: 'Potion',
        text: 'Item text',
        source: 'core',
        kind: 'consumable',
        actions: [],
        effects: [],
      },
    ],
    beastforms: [
      {
        id: 'bf',
        name: 'Wolf',
        nameEn: 'Wolf',
        text: 'Wolf text',
        source: 'core',
        tier: 1,
        examples: 'Wolf',
        trait: 'agility',
        advantageOn: ['Track'],
        disadvantageOn: ['Swim'],
        effects: [],
        features: [feature('bff', 'Howl', 'Howl text')],
        special: 'normal',
      },
    ],
    transformations: [
      {
        id: 'tr',
        name: 'Blessed',
        nameEn: 'Blessed',
        text: 'Transformation text',
        source: 'core',
        questions: [],
        features: [],
      },
    ],
    adversaries: [adversary('adv1', 1), adversary('adv2', 2), adversary('adv3', 3)],
    environments: [
      {
        id: 'env1',
        name: 'Ambush',
        nameEn: 'Ambush',
        text: 'Env text',
        source: 'core',
        tier: 1,
        type: 'event',
        difficulty: 0,
        impulses: 'Surround',
        adversaries: [],
        features: [feature('ef1', 'Surprise', 'Surprise text')],
      },
    ],
  };
  return pack as unknown as ContentPack;
}

const textosEs = {
  cls: { name: 'Guardián', text: 'Texto clase', questions: ['¿Pregunta de clase?'], connections: ['¿Vínculo de clase?'] },
  hope: { name: 'Esperanza', text: 'Texto esperanza' },
  feat: { name: 'Escudo', text: 'Texto rasgo' },
  sub: { name: 'Subclase ES' },
  subf: { name: 'Rasgo sub ES' },
  anc: { name: 'Elfo' },
  ancf: { name: 'Agudo' },
  ancs: { name: 'Gracia' },
  com: { name: 'Errante' },
  comf: { name: 'Viajero' },
  card1: { name: 'Golpe' },
  cardf: { name: 'Atacar' },
  act1: { name: 'Golpear' },
  eff1: { name: 'Ventaja', text: 'Texto efecto', advantageOn: ['Nueva ventaja'] },
  wpn: { name: 'Espada' },
  wf: { name: 'Tajo' },
  arm: { name: 'Cuero' },
  item: { name: 'Poción' },
  bf: { name: 'Lobo', text: 'Texto lobo', advantageOn: ['Rastrear'], disadvantageOn: ['Nadar'] },
  bff: { name: 'Aullido' },
  tr: { name: 'Bendecido' },
  adv1: { name: 'Oso', text: 'Texto oso 1', attack: 'Garras', experiences: ['Ojo', 'Oído', 'Vista'] },
  adv2: { name: 'Osa', text: 'Texto osa 2', attack: 'Garras', experiences: ['Ojo', 'Oído', 'Vista'] },
  adv3: { name: 'Oso', text: 'Texto oso 3', attack: 'Garras', experiences: ['Ojo', 'Oído', 'Vista'] },
  af1: { name: 'Rugido 1', text: 'Texto rugido 1' },
  af2: { name: 'Rugido 2', text: 'Texto rugido 2' },
  af3: { name: 'Rugido 3', text: 'Texto rugido 3' },
  env1: { name: 'Emboscada', text: 'Texto entorno' },
  ef1: { name: 'Sorpresa', text: 'Texto sorpresa' },
};

function escribirContenido(dir: string): void {
  const pack = miniPack();
  const marcos = [
    {
      id: 'f1',
      name: 'Marco base',
      text: 'Texto base',
      cover: '/c.webp',
      official: true,
      guide: 'Guía original',
    },
    {
      id: 'f2',
      name: 'Otro',
      text: 'Otro texto',
      cover: '/d.webp',
      guide: 'Otra guía',
    },
  ];
  writeFileSync(join(dir, 'base.json'), JSON.stringify(pack));
  writeFileSync(join(dir, 'es.json'), JSON.stringify(textosEs));
  writeFileSync(join(dir, 'en.json'), JSON.stringify({ cls: { name: 'NO USAR' } }));
  writeFileSync(join(dir, 'fr.json'), JSON.stringify({ cls: { name: 'Gardien' }, feat: { name: 'Bouclier' } }));
  writeFileSync(join(dir, 'marcos.json'), JSON.stringify(marcos));
  writeFileSync(
    join(dir, 'marcos.es.json'),
    JSON.stringify({ f1: { name: 'Marco ES', text: 'Texto ES' } }),
  );
  writeFileSync(
    join(dir, 'marcos.fr.json'),
    JSON.stringify({ f1: { name: 'Marco FR', text: 'Texte FR' } }),
  );
}

describe('contenido por idioma', () => {
  test('loadContent elige la traducción del idioma, ignora en.json y traduce marcos sin tocar guide', () => {
    const dir = tempDir();
    escribirContenido(dir);

    const es = loadContent({ dir, idioma: 'es' });
    expect(es.idioma).toBe('es');
    expect(es.pack.classes[0]!.name).toBe('Guardián');
    expect(es.pack.classes[0]!.features[0]!.name).toBe('Escudo');
    expect(es.pack.adversaries[0]!.name).toBe('Oso');
    expect(es.frames[0]).toMatchObject({
      name: 'Marco ES',
      text: 'Texto ES',
      guide: 'Guía original',
      cover: '/c.webp',
    });
    expect(es.frames[1]).toMatchObject({ name: 'Otro', text: 'Otro texto', guide: 'Otra guía' });

    const en = loadContent({ dir, idioma: 'en' });
    expect(en.idioma).toBe('en');
    expect(en.pack.classes[0]!.name).toBe('Guardian');
    expect(en.pack.classes[0]!.features[0]!.name).toBe('Shield');
    expect(en.frames[0]!.name).toBe('Marco base');
    expect(en.frames[0]!.guide).toBe('Guía original');

    const fr = loadContent({ dir, idioma: 'fr' });
    expect(fr.idioma).toBe('fr');
    expect(fr.pack.classes[0]!.name).toBe('Gardien');
    expect(fr.pack.classes[0]!.features[0]!.name).toBe('Bouclier');
    expect(fr.pack.classes[0]!.text).toBe('Class text');
    expect(fr.frames[0]).toMatchObject({
      name: 'Marco FR',
      text: 'Texte FR',
      guide: 'Guía original',
    });

    const de = loadContent({ dir, idioma: 'de' });
    expect(de.idioma).toBe('de');
    expect(de.pack.classes[0]!.name).toBe('Guardian');
    expect(de.frames[0]!.name).toBe('Marco base');
  });

  test('con es el contenido y los marcos son los de siempre', () => {
    const es = loadContent({ idioma: 'es' });
    expect(es.idioma).toBe('es');
    expect(es.etag).toBe(content.etag);
    expect(es.framesEtag).toBe(content.framesEtag);
    expect(es.playerGzip.equals(content.playerGzip)).toBe(true);
    expect(es.frames).toEqual(content.frames);
  });

  test('contentFor carga cada idioma al pedirlo y respeta content inyectado', async () => {
    const inyectado = makeTestApp();
    const contentEn = await inyectado.app.request('/dh/api/content?idioma=en');
    const contentEs = await inyectado.app.request('/dh/api/content?idioma=es');
    expect(contentEn.headers.get('etag')).toBe(content.etag);
    expect(contentEs.headers.get('etag')).toBe(content.etag);
    const raw = Buffer.from(await contentEn.arrayBuffer());
    expect(raw.equals(content.playerGzip)).toBe(true);

    const sinInyectar = createApp({
      db: openDatabase(':memory:'),
      fetch: fakeGame().fetch,
      config: { llmApiKey: 'x' },
      webDir: tempDir(),
    });
    const esRes = await sinInyectar.request('/dh/api/content?idioma=es');
    const enRes = await sinInyectar.request('/dh/api/content?idioma=en');
    expect(esRes.headers.get('etag')).not.toBe(enRes.headers.get('etag'));
    const esBody = JSON.parse(
      gunzipSync(new Uint8Array(await esRes.arrayBuffer())).toString('utf8'),
    ) as { classes: { name: string }[] };
    const enBody = JSON.parse(
      gunzipSync(new Uint8Array(await enRes.arrayBuffer())).toString('utf8'),
    ) as { classes: { name: string }[] };
    expect(esBody.classes[0]!.name).not.toBe(enBody.classes[0]!.name);
  });
});

describe('rutas de contenido, marcos y nombres', () => {
  test('content y frames atienden idioma, fallback, ETag propio y Vary', async () => {
    const { app, content: loaded, live } = makeTestApp();
    const vary = 'Accept-Encoding, Cookie, X-Odm-Locale, Accept-Language';

    const en = await app.request('/dh/api/content?idioma=fr');
    expect(en.headers.get('etag')).toBe(loaded.etag);
    expect(en.headers.get('vary')).toBe(vary);
    expect(en.headers.get('cache-control')).toBe('private, no-cache');
    expect(await en.arrayBuffer()).toBeTruthy();

    const frames = await app.request('/dh/api/frames?idioma=en');
    expect(frames.headers.get('etag')).toBe(loaded.framesEtag);
    expect(frames.headers.get('vary')).toBe(vary);
    expect(await frames.json()).toEqual(loaded.frames);

    const cached = await app.request('/dh/api/frames?idioma=en', {
      headers: { 'if-none-match': loaded.framesEtag },
    });
    expect(cached.status).toBe(304);
    expect(cached.headers.get('vary')).toBe(vary);

    const real = createApp({
      db: openDatabase(':memory:'),
      fetch: fakeGame().fetch,
      config: { llmApiKey: 'x' },
      webDir: tempDir(),
    });
    const fallback = await real.request('/dh/api/content?idioma=no-es-idioma', {
      headers: { 'x-odm-locale': 'en' },
    });
    const english = await real.request('/dh/api/content?idioma=en');
    expect(fallback.headers.get('etag')).toBe(english.headers.get('etag'));
    expect(fallback.headers.get('content-encoding')).toBe('gzip');
    const fallbackFrames = await real.request('/dh/api/frames?idioma=no-es-idioma', {
      headers: { 'accept-language': 'en-US,en;q=0.9' },
    });
    expect(fallbackFrames.headers.get('etag')).toBeTruthy();
    expect(fallbackFrames.headers.get('vary')).toBe(vary);
    live.close();
  });

  test('nombres arma el mapa por par de pack, prioriza lo más repetido y cachea con ETag', async () => {
    const pack = miniPack();
    const esLoaded = makeContent(pack, { es: textosEs, idioma: 'es' });
    const enLoaded = makeContent(pack, { es: null, idioma: 'en' });
    const llamadas: Idioma[] = [];
    const router = createContentRoutes({
      content: esLoaded,
      contentFor: (idioma: Idioma) => {
        llamadas.push(idioma);
        return idioma === 'en' ? enLoaded : esLoaded;
      },
    } as unknown as AppContext);

    const response = await router.request('/nombres?de=en&a=es');
    expect(response.status).toBe(200);
    const map = (await response.json()) as Record<string, string>;
    expect(map.Guardian).toBe('Guardián');
    expect(map.Shield).toBe('Escudo');
    expect(map.Bash).toBe('Golpe');
    expect(map.Hit).toBe('Golpear');
    expect(map.Bear).toBe('Oso');
    expect(map.Claws).toBe('Garras');
    expect(map['Keen Senses']).toBe('Ojo');
    expect(map.Track).toBe('Rastrear');
    expect(map.Swim).toBe('Nadar');
    expect(map['Old advantage']).toBe('Nueva ventaja');
    expect(map['Bear text 1']).toBe('Texto oso 1');
    expect(map['Env text']).toBe('Texto entorno');
    expect(map['Class question?']).toBe('¿Pregunta de clase?');
    expect(map['Class link?']).toBe('¿Vínculo de clase?');
    expect(map.Ambush).toBe('Emboscada');
    expect(map.Surprise).toBe('Sorpresa');
    expect(map['Class text']).toBeUndefined();
    expect(map['Card text']).toBeUndefined();
    expect(map['Roar text 1']).toBeUndefined();
    expect(map['Wolf text']).toBeUndefined();

    const etag = response.headers.get('etag')!;
    expect(etag).toBeTruthy();
    expect(llamadas).toEqual(['en', 'es']);
    const cached = await router.request('/nombres?de=en&a=es', {
      headers: { 'if-none-match': etag },
    });
    expect(cached.status).toBe(304);
    expect(cached.headers.get('etag')).toBe(etag);
    expect(llamadas).toEqual(['en', 'es']);

    const same = await router.request('/nombres?de=es&a=es');
    expect(await same.json()).toEqual({});
    expect(llamadas).toEqual(['en', 'es']);

    const abierto = makeTestApp();
    const sinSesion = await abierto.app.request('/dh/api/nombres?de=es&a=es');
    expect(sinSesion.status).toBe(200);
    expect(await sinSesion.json()).toEqual({});
    abierto.live.close();
  });
});

describe('página, rechazos y avisos', () => {
  test('la página pone lang según la petición, varía por cookie/accept-language y relee si cambia la fecha', async () => {
    const dir = tempDir();
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html lang="es-MX"><body>uno</body></html>',
    );
    writeFileSync(join(dir, 'otro.txt'), 'contenido estático');
    const { app, db, live } = makeTestApp({ webDir: dir });

    const fr = await app.request('/dh/', { headers: { 'x-odm-locale': 'fr' } });
    expect(fr.status).toBe(200);
    expect(await fr.text()).toContain('<html lang="fr-FR">');
    expect(fr.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(fr.headers.get('cache-control')).toBe('no-cache');
    expect(fr.headers.get('content-type')).toContain('text/html');

    const sinDiagonal = await app.request('/dh', { headers: { 'x-odm-locale': 'fr' } });
    expect(sinDiagonal.status).toBe(200);
    expect(await sinDiagonal.text()).toContain('<html lang="fr-FR">');
    expect(sinDiagonal.headers.get('content-type')).toContain('text/html');

    const fallback = await app.request('/dh/partida/abc', {
      headers: { cookie: 'odm_locale=de' },
    });
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain('<html lang="de">');

    const browser = await app.request('/dh/index.html', {
      headers: { 'accept-language': 'ru-RU,ru;q=0.9' },
    });
    expect(browser.status).toBe(200);
    expect(await browser.text()).toContain('<html lang="ru-RU">');

    const head = await app.request('/dh/', {
      method: 'HEAD',
      headers: { 'x-odm-locale': 'en' },
    });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(head.headers.get('content-type')).toContain('text/html');
    expect(head.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(head.headers.get('cache-control')).toBe('no-cache');

    const other = await app.request('/dh/otro.txt');
    expect(other.status).toBe(200);
    expect(await other.text()).toBe('contenido estático');

    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html lang="es"><body>dos</body></html>',
    );
    const future = new Date(Date.now() + 5000);
    utimesSync(join(dir, 'index.html'), future, future);
    const changed = await app.request('/dh/', { headers: { 'x-odm-locale': 'en' } });
    const changedText = await changed.text();
    expect(changedText).toContain('dos');
    expect(changedText).toContain('<html lang="en-US">');
    db.close();
    live.close();
  });

  test('los rechazos JSON de la API se traducen en un solo middleware, también los de onError', async () => {
    const { app, live } = makeTestApp();
    const sinSesionEs = await app.request('/dh/api/campaigns');
    expect(sinSesionEs.status).toBe(401);
    expect(await sinSesionEs.json()).toEqual({ error: 'Necesitas iniciar sesión.' });

    const sinSesionEn = await app.request('/dh/api/campaigns', {
      headers: { 'x-odm-locale': 'en' },
    });
    expect(sinSesionEn.status).toBe(401);
    expect(await sinSesionEn.json()).toEqual({ error: 'You need to sign in.' });

    const rutaOnError = await app.request('/dh/api/campaigns/no-existe', {
      headers: authHeaders('tok-ana', { 'x-odm-locale': 'fr' }),
    });
    expect(rutaOnError.status).toBe(404);
    expect(await rutaOnError.json()).toEqual({ error: 'La partie n’existe pas.' });

    const ruta404 = await app.request('/dh/api/no-existe', {
      headers: authHeaders('tok-ana', { 'x-odm-locale': 'en' }),
    });
    expect(ruta404.status).toBe(404);
    expect(await ruta404.json()).toEqual({ error: 'Not found' });
    live.close();
  });

  test('avisos de miembros y al unirse usan el idioma de la partida', async () => {
    const avisos: Aviso[] = [];
    const puente: Puente = {
      vivo: true,
      actualiza: async () => undefined,
      admins: () => new Set<string>(),
      avisa: (lista) => avisos.push(...lista),
      vistos: () => undefined,
      uso: () => undefined,
      cierra: () => undefined,
    };
    const live = createLive();
    const campaign = {
      id: 'c1',
      language: 'fr',
      members: [
        { userId: 'u1', name: 'Ana', avatar: null, characterId: null, lastSeenAt: '' },
        { userId: 'u2', name: 'Beto', avatar: null, characterId: null, lastSeenAt: '' },
      ],
    } as Campaign;
    avisarMiembros(
      puente,
      live,
      campaign,
      'dh_lista',
      'La partida «Faro» está lista para empezar.',
      '/dh/partida/c1',
    );
    expect(avisos).toHaveLength(2);
    expect(avisos[0]!.body).toBe('La partie « Faro » est prête à commencer.');

    avisos.length = 0;
    const vieja = { ...campaign, language: undefined } as Campaign;
    avisarMiembros(puente, live, vieja, 'dh_lista', 'La partida «Faro» está lista para empezar.', '/dh/partida/c1');
    expect(avisos[0]!.body).toBe('La partida «Faro» está lista para empezar.');
    live.close();

    const appAvisos = makeTestApp({ puente });
    const created = await appAvisos.app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ title: 'Mesa', frame: 'libre', premise: 'Idea', avoid: '', language: 'en' }),
    });
    const camp = (await created.json()) as CampaignView;
    expect(camp.language).toBe('en');
    const join = await appAvisos.app.request('/dh/api/join', {
      method: 'POST',
      headers: authHeaders('tok-beto', { 'content-type': 'application/json' }),
      body: JSON.stringify({ code: camp.code }),
    });
    expect(join.status).toBe(200);
    expect(avisos.at(-1)!.body).toBe('Beto joined “Mesa”.');
    appAvisos.live.close();
  });
});

describe('idioma de la historia, mesa y personajes', () => {
  test('crear y cambiar idioma de campaña, y partidas viejas en es', async () => {
    const { app, db, live } = makeTestApp();
    const created = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        'content-type': 'application/json',
        'x-odm-locale': 'fr',
      }),
      body: JSON.stringify({ title: 'Mesa', frame: 'libre', premise: 'Idea', avoid: '' }),
    });
    expect(created.status).toBe(200);
    const view = (await created.json()) as CampaignView;
    expect(view.language).toBe('fr');

    const patch = await app.request(`/dh/api/campaigns/${view.id}`, {
      method: 'PATCH',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ language: 'en' }),
    });
    expect(patch.status).toBe(200);
    expect(((await patch.json()) as CampaignView).language).toBe('en');

    const doc = db.getCampaign(view.id)!;
    doc.status = 'playing';
    db.saveCampaign(doc);
    const blocked = await app.request(`/dh/api/campaigns/${view.id}`, {
      method: 'PATCH',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ language: 'de' }),
    });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({
      error: 'El idioma de la historia se elige antes de empezar.',
    });
    expect(db.getCampaign(view.id)!.language).toBe('en');

    const old = db.getCampaign(view.id)!;
    delete old.language;
    db.saveCampaign(old);
    const oldView = await app.request(`/dh/api/campaigns/${view.id}`, {
      headers: authHeaders('tok-ana'),
    });
    expect(((await oldView.json()) as CampaignView).language).toBe('es');
    live.close();
  });

  test('la mesa usa el idioma de la campaña al ver y restaurar', async () => {
    const { app, db, live } = makeTestApp();
    const campaign = await createCampaign(app);
    const char = await createCharacter(app, 'tok-ana', 'Kael');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ characterId: char.id }),
    });
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.language = 'en';
      db.saveCampaign(doc);
    });

    const en = loadContent({ idioma: 'en' });
    const es = content;
    const table = createTable({
      db,
      contentFor: (idioma) => (idioma === 'en' ? en : es),
      live,
    });
    const current = table.view(campaign.id)!;
    const stored = db.getCharacter(char.id)!;
    const classEn = en.ix.cls(stored.classId)!;
    const namesEn = [...classEn.features.map((entry) => entry.name), classEn.hope.name];
    expect(
      current.characters[0]!.sheet.features.some((entry) => namesEn.includes(entry.feature.name)),
    ).toBe(true);

    table.snapshot(campaign.id, 'input');
    table.updateTable(campaign.id, (g) => {
      g.c.title = 'Cambiada';
    });
    const restored = table.restore(campaign.id, 'input')!;
    expect(restored.view.title).toBe(campaign.title);
    expect(
      restored.view.characters[0]!.sheet.features.some((entry) =>
        namesEn.includes(entry.feature.name),
      ),
    ).toBe(true);
    live.close();
  });

  test('personajes: se guarda con el idioma de la partida o la petición y la hoja vuelve en el de la petición', async () => {
    const es = content;
    const en = loadContent({ idioma: 'en' });
    const base = makeTestApp();
    const llamadas: Idioma[] = [];
    const contentFor = (idioma: Idioma) => {
      llamadas.push(idioma);
      return idioma === 'en' ? en : es;
    };
    const table = createTable({ db: base.db, contentFor, live: base.live });
    const ctx = {
      db: base.db,
      content: es,
      contentFor,
      table,
      turns: { isBusy: () => false },
      now: () => new Date().toISOString(),
      newId: () => crypto.randomUUID(),
    } as unknown as AppContext;
    const router = new Hono<AppEnv>();
    router.use('*', async (c, next) => {
      c.set('user', { id: '42', name: 'Ana', avatar: null, isAdmin: true });
      await next();
    });
    router.route('/dh/api', createCharacterRoutes(ctx));

    const draft = makeDraft('Kael');
    const created = await router.request('/dh/api/characters', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-odm-locale': 'en' },
      body: JSON.stringify(draft),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as CharacterView & { id: string };
    expect(llamadas).toContain('en');
    const ancestryEn = en.ix.ancestry(draft.ancestryId)!.name;
    expect(createdBody.character.ancestryName).toBe(ancestryEn);

    const listEs = await router.request('/dh/api/characters', {
      headers: { 'x-odm-locale': 'es' },
    });
    const list = (await listEs.json()) as (CharacterView & { id: string })[];
    const viewed = list.find((entry) => entry.id === createdBody.id)!;
    const classEs = es.ix.cls(draft.classId)!;
    const namesEs = [...classEs.features.map((entry) => entry.name), classEs.hope.name];
    expect(viewed.sheet.features.some((entry) => namesEs.includes(entry.feature.name))).toBe(true);

    const campaign = await createCampaign(base.app);
    base.db.tx(() => {
      const doc = base.db.getCampaign(campaign.id)!;
      doc.language = 'en';
      base.db.saveCampaign(doc);
      const stored = base.db.getCharacter(createdBody.id)!;
      stored.campaignId = campaign.id;
      base.db.saveCharacter(stored);
    });

    llamadas.length = 0;
    const copy = await router.request(`/dh/api/characters/${createdBody.id}/copy`, {
      method: 'POST',
      headers: { 'x-odm-locale': 'es' },
    });
    expect(copy.status).toBe(200);
    expect(llamadas).toContain('en');
    expect(llamadas).toContain('es');
    const copyBody = (await copy.json()) as CharacterView & { id: string };
    const copyEl = copyBody.sheet.features.find((entry) => namesEs.includes(entry.feature.name));
    expect(copyEl).toBeTruthy();

    llamadas.length = 0;
    const storedChar = base.db.getCharacter(createdBody.id)!;
    const equip = await router.request(`/dh/api/characters/${createdBody.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-odm-locale': 'es' },
      body: JSON.stringify({
        gear: { key: `weapon:${storedChar.equip.primary}`, move: 'off' },
      }),
    });
    expect(equip.status).toBe(200);
    expect(llamadas).toContain('en');
    expect(llamadas).toContain('es');

    base.db.tx(() => {
      const stored = base.db.getCharacter(createdBody.id)!;
      stored.levelsPending = 1;
      base.db.saveCharacter(stored);
    });
    const card = es.ix.pack.cards.find(
      (entry) =>
        entry.level === 1 &&
        es.ix.cls(storedChar.classId)!.domains.includes(entry.domain) &&
        !storedChar.cards.some((owned) => owned.id === entry.id),
    )!;
    llamadas.length = 0;
    const level = await router.request(`/dh/api/characters/${createdBody.id}/level`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-odm-locale': 'es' },
      body: JSON.stringify({
        level: 2,
        advances: [
          { kind: 'hp', tier: 2 },
          { kind: 'stress', tier: 2 },
        ],
        cardId: card.id,
        swap: null,
        newExperience: { id: '', name: 'Nueva experiencia', value: 2 },
        companionUpgrade: null,
      }),
    });
    expect(level.status).toBe(200);
    expect(llamadas).toContain('en');
    expect(llamadas).toContain('es');

    const unseated = await router.request('/dh/api/characters', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-odm-locale': 'fr' },
      body: JSON.stringify(makeDraft('Sin mesa')),
    });
    expect(unseated.status).toBe(200);
    const unseatedBody = (await unseated.json()) as CharacterView & { id: string };
    expect(unseatedBody.character.campaignId).toBeNull();
    base.live.close();
  });

  test('suggest usa el idioma de la petición', async () => {
    let prompt = '';
    const llm: Llm = {
      async chat(messages): Promise<ChatResult> {
        prompt = messages.map((message) => message.content).join('\n');
        return {
          text: '',
          calls: [
            { id: '1', name: 'entregar_personaje', arguments: JSON.stringify({ nombre: 'Nova' }) },
          ],
          usage: { prompt: 1, completion: 1 },
          finish: 'tool_calls',
          ms: 1,
        };
      },
    };
    const db = openDatabase(':memory:');
    const live = createLive();
    const app = createApp({
      db,
      live,
      llm,
      fetch: fakeGame().fetch,
      config: { llmApiKey: 'x' },
      webDir: tempDir(),
    });
    const draft = makeDraft('Borrador');
    const enRes = await app.request('/dh/api/characters/suggest', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        'content-type': 'application/json',
        'x-odm-locale': 'en',
      }),
      body: JSON.stringify({ draft, want: 'nombre' }),
    });
    expect(enRes.status).toBe(200);
    const classEn = loadContent({ idioma: 'en' }).ix.cls(draft.classId)!;
    expect(prompt).toContain(classEn.name);

    const esRes = await app.request('/dh/api/characters/suggest', {
      method: 'POST',
      headers: authHeaders('tok-ana', {
        'content-type': 'application/json',
        'x-odm-locale': 'es',
      }),
      body: JSON.stringify({ draft, want: 'nombre' }),
    });
    expect(esRes.status).toBe(200);
    const classEs = content.ix.cls(draft.classId)!;
    expect(prompt).toContain(classEs.name);
    db.close();
    live.close();
  });
});

describe('historia en el idioma de quien lee y nombres de objetos', () => {
  test('capítulos, cronología, misiones y hechos se traducen solo en lo que escribe el programa', async () => {
    const { app, db, live } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'Historia traducida');
    const journalEntry = (
      partial: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'kind' | 'title'>,
    ): JournalEntry => ({
      text: '',
      state: '',
      knownBy: '',
      secret: false,
      portrait: null,
      updatedAt: '2024-01-01T00:00:00.000Z',
      ...partial,
    });
    const messages: Message[] = [
      {
        id: 's1',
        seq: 1,
        kind: 'scene',
        userId: null,
        characterId: null,
        text: 'El faro gime…',
        data: { type: 'scene', title: 'Capítulo 3', place: 'Costa', image: null },
        at: '2024-01-04T10:00:00.000Z',
      },
      {
        id: 's2',
        seq: 2,
        kind: 'scene',
        userId: null,
        characterId: null,
        text: '',
        data: { type: 'scene', title: '', place: '', image: null },
        at: '2024-01-05T10:00:00.000Z',
      },
    ];
    db.tx(() => {
      const doc = db.getCampaign(campaign.id)!;
      doc.chapter = { number: 3, title: '' };
      doc.chapters = [
        {
          number: 1,
          title: '',
          summary: '',
          moments: [],
          closedAt: '2024-01-10T00:00:00.000Z',
        },
        {
          number: 2,
          title: 'Capítulo 3',
          summary: '',
          moments: [],
          closedAt: '2024-02-10T00:00:00.000Z',
        },
      ];
      doc.journal = [
        journalEntry({
          id: 'p1',
          kind: 'place',
          title: 'Costa',
          role: 'Costa',
          text: 'El faro gime…',
          seen: [1],
          createdAt: '2024-01-03T10:00:00.000Z',
          updatedAt: '2024-01-03T10:00:00.000Z',
        }),
        journalEntry({
          id: 'n1',
          kind: 'npc',
          title: 'Marta',
          role: 'Herrera',
          text: 'Atiende el faro.',
          seen: [2],
          bonds: [
            {
              characterId: 'x',
              tier: 'devoted',
              why: 'La salvó',
              history: [],
            },
          ],
        }),
        journalEntry({
          id: 'qdone',
          kind: 'quest',
          title: 'Misión cumplida',
          text: 'Ve al faro.',
          state: 'done',
          seen: [1],
        }),
        journalEntry({
          id: 'qfailed',
          kind: 'quest',
          title: 'Misión fallida',
          text: 'Cae.',
          state: 'failed',
          seen: [1],
        }),
        journalEntry({
          id: 'qdj',
          kind: 'quest',
          title: 'Capítulo 3',
          text: 'Texto del DJ.',
          state: 'open',
          seen: [1],
        }),
        journalEntry({
          id: 'f1',
          kind: 'fact',
          title: 'Hecho',
          text: 'Algo pasó.',
          knownBy: 'Ana y Beto',
        }),
        journalEntry({
          id: 'f2',
          kind: 'fact',
          title: 'Silencioso',
          text: 'Nada más.',
        }),
      ];
      db.saveCampaign(doc);
      for (const message of messages) db.insertMessage(campaign.id, message);
    });

    const doc = db.getCampaign(campaign.id)!;
    const tEn = creaTraductor('en', {
      mesa: {
        'Capítulo {0}': 'Chapter {0}',
        'Capítulo 3': 'Chapter 3',
        Escena: 'Scene',
        'En curso.': 'Ongoing.',
        Cumplida: 'Fulfilled',
        'Fracasó': 'Failed',
        '{0} Lo saben: {1}.': '{0} Known by: {1}.',
        'El faro gime…': 'The lighthouse moans…',
        'devoción': 'devotion',
      },
      web: {},
    });

    const chaptersEn = historia.chapters(doc, tEn);
    expect(chaptersEn.chapters.map((item) => item.title)).toEqual([
      'Chapter 1',
      'Capítulo 3',
      '',
    ]);
    const chaptersEs = historia.chapters(doc);
    expect(chaptersEs.chapters.map((item) => item.title)).toEqual([
      'Capítulo 1',
      'Capítulo 3',
      '',
    ]);

    const rowsEn = historia.timeline(doc, messages, tEn).rows;
    expect(rowsEn.every((row) => row.when.startsWith('Chapter '))).toBe(true);
    expect(rowsEn.find((row) => row.id === 'chapter-1')!.title).toBe('Chapter 1');
    expect(rowsEn.find((row) => row.id === 'chapter-2')!.title).toBe('Capítulo 3');
    expect(rowsEn.find((row) => row.id === 'chapter-open-3')).toMatchObject({
      title: 'Chapter 3',
      detail: 'Ongoing.',
      when: 'Chapter 3',
    });
    expect(rowsEn.find((row) => row.id === 'scene-s1')).toMatchObject({
      title: 'Capítulo 3',
      detail: 'Costa. The lighthouse moans…',
      when: 'Chapter 1',
    });
    expect(rowsEn.find((row) => row.id === 'scene-s2')!.title).toBe('Scene');
    expect(rowsEn.find((row) => row.id === 'quest-qdone')!.detail).toContain('Fulfilled');
    expect(rowsEn.find((row) => row.id === 'quest-qfailed')!.detail).toContain('Failed');
    const djQuest = rowsEn.find((row) => row.id === 'quest-qdj')!;
    expect(djQuest.title).toBe('Capítulo 3');
    expect(djQuest.detail).toContain('Texto del DJ.');

    const rowsEs = historia.timeline(doc, messages).rows;
    expect(rowsEs.every((row) => row.when.startsWith('Capítulo '))).toBe(true);
    expect(rowsEs.find((row) => row.id === 'chapter-1')!.title).toBe('Capítulo 1');
    expect(rowsEs.find((row) => row.id === 'chapter-2')!.title).toBe('Capítulo 3');
    expect(rowsEs.find((row) => row.id === 'chapter-open-3')).toMatchObject({
      title: 'Capítulo 3',
      detail: 'En curso.',
      when: 'Capítulo 3',
    });
    expect(rowsEs.find((row) => row.id === 'scene-s1')).toMatchObject({
      title: 'Capítulo 3',
      detail: 'Costa. El faro gime…',
    });
    expect(rowsEs.find((row) => row.id === 'scene-s2')!.title).toBe('Escena');
    expect(rowsEs.find((row) => row.id === 'quest-qdone')!.detail).toBe('Ve al faro. Cumplida.');
    expect(rowsEs.find((row) => row.id === 'quest-qfailed')!.detail).toBe('Cae. Fracasó.');

    const questsEn = historia.quests(doc);
    expect(questsEn.quests.find((item) => item.id === 'qdj')!.title).toBe('Capítulo 3');
    expect(questsEn.quests.find((item) => item.id === 'qdone')!.status).toBe('done');
    expect(questsEn.quests.find((item) => item.id === 'qdone')!.objectives[0]!.text).toBe(
      'Ve al faro.',
    );

    const factsEn = historia.facts(doc, tEn);
    expect(factsEn.map((item) => item.fact)).toEqual([
      'Algo pasó. Known by: Ana y Beto.',
      'Nada más.',
    ]);
    expect(historia.facts(doc).map((item) => item.fact)).toEqual([
      'Algo pasó. Lo saben: Ana y Beto.',
      'Nada más.',
    ]);

    const relEn = historia.relationships(doc, new Map([['x', 'Kael']]), tEn);
    expect(relEn.relationships[0]).toMatchObject({
      characterName: 'Kael',
      subjectName: 'Marta',
      tierLabel: 'devotion',
    });
    expect(historia.relationships(doc, new Map([['x', 'Kael']])).relationships[0]).toMatchObject({
      tierLabel: 'devoción',
    });

    const motorEn = await app.request(
      `/dh/api/motor/campaigns/${campaign.id}/chapters`,
      { headers: authHeaders('tok-ana', { 'x-odm-locale': 'en' }) },
    );
    expect(motorEn.status).toBe(200);
    expect(((await motorEn.json()) as { chapters: { title: string }[] }).chapters[0]!.title).toBe(
      'Chapter 1',
    );
    const motorFacts = await app.request(`/dh/api/motor/campaigns/${campaign.id}/facts`, {
      headers: authHeaders('tok-ana', { 'x-odm-locale': 'en' }),
    });
    expect(
      ((await motorFacts.json()) as { facts: { fact: string }[] }).facts[0]!.fact,
    ).toBe('Algo pasó. Known by: Ana y Beto.');
    const motorEs = await app.request(`/dh/api/motor/campaigns/${campaign.id}/facts`, {
      headers: authHeaders('tok-ana'),
    });
    expect(
      ((await motorEs.json()) as { facts: { fact: string }[] }).facts[0]!.fact,
    ).toBe('Algo pasó. Lo saben: Ana y Beto.');
    live.close();
  });

  test('itemsNamed usa la definición, conserva referencias y no toca objetos sin defId', () => {
    const pack = miniPack();
    const esLoaded = makeContent(pack, { es: textosEs, idioma: 'es' });
    const enLoaded = makeContent(pack, { es: null, idioma: 'en' });
    const original = [
      { id: 'a', defId: 'item', name: 'Potion', qty: 1, note: '' },
      { id: 'b', defId: 'wpn', name: 'Sword', qty: 1, note: '' },
      { id: 'c', defId: 'arm', name: 'Leather', qty: 1, note: '' },
      { id: 'd', defId: null, name: 'Reliquia', qty: 1, note: '' },
      { id: 'e', defId: 'no-existe', name: 'Misterio', qty: 1, note: '' },
    ];
    const named = itemsNamed(original, esLoaded.ix);
    expect(named).not.toBe(original);
    expect(named.map((item) => item.name)).toEqual([
      'Poción',
      'Espada',
      'Cuero',
      'Reliquia',
      'Misterio',
    ]);
    expect(named[3]).toBe(original[3]);
    expect(named[4]).toBe(original[4]);
    expect(original.map((item) => item.name)).toEqual([
      'Potion',
      'Sword',
      'Leather',
      'Reliquia',
      'Misterio',
    ]);
    expect(itemsNamed(named, esLoaded.ix)).toBe(named);
    const custom = [named[3]!];
    expect(itemsNamed(custom, enLoaded.ix)).toBe(custom);
  });

  test('PATCH de items y sentar usan el idioma que toca y guardan lo que corresponde', async () => {
    const db = openDatabase(':memory:');
    const live = createLive();
    const app = createApp({
      db,
      live,
      fetch: fakeGame().fetch,
      config: { llmApiKey: 'x' },
      webDir: tempDir(),
    });
    const en = loadContent({ idioma: 'en' });
    const es = content;
    const nombre = (
      ix: typeof es.ix,
      defId: string,
    ): string | undefined =>
      ix.item(defId)?.name ?? ix.weapon(defId)?.name ?? ix.armor(defId)?.name;

    const char = await createCharacter(app, 'tok-ana', 'Kael');
    const initial = db.getCharacter(char.id)!;
    const defined = initial.items.find((item) => item.defId && nombre(es.ix, item.defId) !== nombre(en.ix, item.defId))!;
    expect(defined).toBeTruthy();
    const expectedEs = nombre(es.ix, defined.defId!)!;
    const expectedEn = nombre(en.ix, defined.defId!)!;
    expect(expectedEs).not.toBe(expectedEn);
    db.tx(() => {
      const stored = db.getCharacter(char.id)!;
      stored.items.push({
        id: 'custom-1',
        defId: null,
        name: 'Reliquia rara',
        qty: 1,
        note: '',
      });
      db.saveCharacter(stored);
    });

    const campaignEs = await createCampaign(app, 'tok-ana', 'Mesa española');
    const seatEs = await app.request(`/dh/api/campaigns/${campaignEs.id}/seat`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ characterId: char.id }),
    });
    expect(seatEs.status).toBe(200);

    const storedEs = db.getCharacter(char.id)!;
    const itemsEn = storedEs.items.map((item) => {
      if (!item.defId) return { ...item };
      const name = nombre(en.ix, item.defId);
      return name ? { ...item, name } : { ...item };
    });
    const patch = await app.request(`/dh/api/characters/${char.id}`, {
      method: 'PATCH',
      headers: authHeaders('tok-ana', {
        'content-type': 'application/json',
        'x-odm-locale': 'en',
      }),
      body: JSON.stringify({ items: itemsEn }),
    });
    expect(patch.status).toBe(200);
    const patchedView = (await patch.json()) as CharacterView;
    expect(patchedView.character.items.find((item) => item.defId === defined.defId)!.name).toBe(
      expectedEn,
    );
    const storedAfterPatch = db.getCharacter(char.id)!;
    expect(storedAfterPatch.items.find((item) => item.defId === defined.defId)!.name).toBe(
      expectedEs,
    );
    expect(storedAfterPatch.items.find((item) => item.id === 'custom-1')!.name).toBe(
      'Reliquia rara',
    );

    const createdEnCampaign = await app.request('/dh/api/campaigns', {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({
        title: 'Mesa inglesa',
        frame: 'libre',
        premise: 'Idea',
        avoid: '',
        language: 'en',
      }),
    });
    const campaignEn = (await createdEnCampaign.json()) as CampaignView;
    const char2 = await createCharacter(app, 'tok-ana', 'Nima');
    db.tx(() => {
      const stored = db.getCharacter(char2.id)!;
      stored.items.push({
        id: 'custom-2',
        defId: null,
        name: 'Amuleto propio',
        qty: 1,
        note: '',
      });
      db.saveCharacter(stored);
    });
    const beforeSeat = db.getCharacter(char2.id)!;
    const seatEn = await app.request(`/dh/api/campaigns/${campaignEn.id}/seat`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ characterId: char2.id }),
    });
    expect(seatEn.status).toBe(200);
    const storedEn = db.getCharacter(char2.id)!;
    for (const item of storedEn.items) {
      if (!item.defId) continue;
      const expected = nombre(en.ix, item.defId);
      if (expected) expect(item.name).toBe(expected);
    }
    expect(
      storedEn.items.some(
        (item) =>
          beforeSeat.items.find((before) => before.id === item.id)?.name !== item.name,
      ),
    ).toBe(true);
    expect(storedEn.items.find((item) => item.id === 'custom-2')!.name).toBe('Amuleto propio');
    expect(
      storedEn.items.some(
        (item) => item.id !== 'custom-2' && item.defId === null && item.name === 'Amuleto propio',
      ),
    ).toBe(false);

    db.close();
    live.close();
  });
});

describe('arranque con catálogo ausente', () => {
  test('cargar un idioma sin archivo de catálogo no falla', async () => {
    const actual = await vi.importActual<typeof import('../src/idiomas/servidor.ts')>(
      '../src/idiomas/servidor.ts',
    );
    expect(() => actual.traductorDe('ru')).not.toThrow();
    expect(actual.traductorDe('ru').linea('texto')).toBe('texto');
    expect(() => loadContent({ idioma: 'ru' })).not.toThrow();

    const script = [
      "import { loadContent } from './src/server/content.ts';",
      "import { traductorDe } from './src/idiomas/servidor.ts';",
      "const c = loadContent({ idioma: 'ru' });",
      "if (c.idioma !== 'ru') process.exit(1);",
      "traductorDe('ru').linea('x');",
    ].join('\n');
    const output = execFileSync(
      process.execPath,
      ['--import', './src/puertos/registro.mjs', '--input-type=module', '-e', script],
      { cwd: process.cwd(), stdio: 'pipe' },
    );
    expect(output.length).toBe(0);
  });
});
