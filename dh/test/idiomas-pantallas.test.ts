import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type {
  AdversaryView,
  CampaignView,
  CharacterView,
  Feature,
  Message,
  Sheet,
} from '../src/shared/types.ts';
import type { TableState } from '../src/web/store/merge.ts';
import { makeCharacter } from './personajes.ts';

const control = vi.hoisted(() => ({
  hayQueLeer: true,
  valores: new Map<string, string>(),
  lineas: new Map<string, string>(),
  nombres: new Map<string, string>(),
  ponNombres: [] as Array<[string, ReadonlyMap<string, string>]>,
}));

vi.mock('../src/idiomas/cliente.ts', () => {
  const rellena = (texto: string, valores: readonly unknown[] = []): string =>
    texto.replace(/\{(\d+)\}/g, (hueco, i: string) =>
      Number(i) < valores.length ? String(valores[Number(i)]) : hueco,
    );
  const _t = (clave: string, valores: readonly unknown[] = []): string => rellena(clave, valores);
  return {
    IDIOMA: 'fr',
    hayQueLeer: () => control.hayQueLeer,
    leeValor: (texto: string) =>
      control.nombres.get(texto) ?? control.valores.get(texto) ?? texto,
    leeNombre: (texto: string) => control.nombres.get(texto) ?? texto,
    leeLinea: (texto: string) => control.lineas.get(texto) ?? texto,
    ponNombres: (_mesa: string, nombres: ReadonlyMap<string, string>) => {
      control.ponNombres.push([_mesa, new Map(nombres)]);
      for (const [clave, valor] of nombres) control.nombres.set(clave, valor);
    },
    _t,
    _r: _t,
  };
});

import {
  odmLocaleHeaders,
  readLocaleChoice,
  setServerLocale,
  useT,
  useTp,
  writeLocaleChoice,
} from '../src/puertos/idioma.ts';
import { requestT } from '../src/puertos/request-locale.ts';
import { datosNuevaPartida, opcionesIdioma } from '../src/web/pages/NuevaPartida.tsx';
import { campaignCreateSchema } from '../src/shared/api.ts';
import {
  original,
  traduceAction,
  traduceEffect,
  traduceEstado,
  traduceFeature,
  traduceMensaje,
  traduceSheet,
} from '../src/web/store/traduce.ts';
import { juntaNotas } from '../src/web/table/cronica-notas.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  control.hayQueLeer = true;
  control.valores.clear();
  control.lineas.clear();
  control.nombres.clear();
  control.ponNombres.length = 0;
});

function leerJson<T>(ruta: string): T {
  return JSON.parse(readFileSync(new URL(ruta, import.meta.url), 'utf8')) as T;
}

describe('catálogos generados por idioma', () => {
  test('cada idioma trae las mismas claves que el español y sus propios textos', () => {
    const es = leerJson<Record<string, { messages: Record<string, string>; contexts: Record<string, Record<string, string>>; plurals: Record<string, unknown> }>>('../src/web/motor/textos.gen.json');
    const partes = ['textos', 'textos-mesa', 'textos-cuenta'];
    const esPorParte = new Map(
      partes.map((parte) => [
        parte,
        parte === 'textos' ? es : leerJson<typeof es>(`../src/web/motor/${parte}.gen.json`),
      ]),
    );
    for (const idioma of ['fr', 'de', 'zh', 'tr', 'ru']) {
      const fuente = leerJson<{ messages: Record<string, string>; contexts: Record<string, Record<string, string>>; plurals: Record<string, unknown> }>(`../../src/lib/i18n/${idioma}.json`);
      // Lo que el motor no trae, o trae mal, sale de nuestras correcciones.
      const nuestro = leerJson<{ messages: Record<string, string>; plurals: Record<string, unknown> }>(`../content/idiomas/motor.${idioma}.json`);
      for (const parte of partes) {
        const español = esPorParte.get(parte)!;
        const traducido = leerJson<{ messages: Record<string, string>; contexts: Record<string, Record<string, string>>; plurals: Record<string, unknown> }>(`../src/web/motor/${parte}.${idioma}.gen.json`);
        expect(Object.keys(traducido.messages), `${idioma} ${parte} messages`).toEqual(expect.arrayContaining(Object.keys(español.messages)));
        expect(Object.keys(traducido.contexts), `${idioma} ${parte} contexts`).toEqual(expect.arrayContaining(Object.keys(español.contexts)));
        expect(Object.keys(traducido.plurals), `${idioma} ${parte} plurals`).toEqual(expect.arrayContaining(Object.keys(español.plurals)));
        for (const clave of Object.keys(español.messages)) {
          expect(traducido.messages[clave], `${idioma} ${parte} ${clave}`).toBe(nuestro.messages[clave] ?? fuente.messages[clave]);
        }
        for (const clave of Object.keys(español.plurals)) {
          expect(traducido.plurals[clave], `${idioma} ${parte} ${clave}`).toEqual(nuestro.plurals[clave] ?? fuente.plurals[clave]);
        }
      }
      expect(JSON.stringify(leerJson(`../src/web/motor/textos.${idioma}.gen.json`))).not.toBe(
        JSON.stringify(es.messages),
      );
    }
  });

  test('en solo lleva las correcciones de content/idiomas/motor.en.json encima', () => {
    const correcciones = leerJson<{
      messages?: Record<string, string>;
      contexts?: Record<string, Record<string, string>>;
      plurals?: Record<string, unknown>;
    }>('../content/idiomas/motor.en.json');
    const partes = ['textos', 'textos-mesa', 'textos-cuenta'].map((parte) =>
      leerJson<{
        messages: Record<string, string>;
        contexts: Record<string, Record<string, string>>;
        plurals: Record<string, unknown>;
      }>(`../src/web/motor/${parte}.en.gen.json`),
    );
    const juntar = (campo: 'messages' | 'contexts' | 'plurals') =>
      Object.assign({}, ...partes.map((parte) => parte[campo]));
    for (const campo of ['messages', 'contexts', 'plurals'] as const) {
      const esperado = correcciones[campo] ?? {};
      const actual = juntar(campo);
      expect(Object.keys(actual).sort(), campo).toEqual(Object.keys(esperado).sort());
      for (const clave of Object.keys(esperado)) {
        expect(actual[clave], `${campo} ${clave}`).toEqual(esperado[clave]);
      }
    }
  });
});

describe('elección compartida', () => {
  test('guarda, lee, borra con auto, escribe cookie y recarga', () => {
    const almacen = new Map<string, string>();
    const cookies: string[] = [];
    const reload = vi.fn();
    const document = {
      get cookie() {
        return cookies.join('; ');
      },
      set cookie(valor: string) {
        cookies.push(valor);
      },
    };
    const window = {
      localStorage: {
        getItem: (clave: string) => almacen.get(clave) ?? null,
        setItem: (clave: string, valor: string) => almacen.set(clave, valor),
        removeItem: (clave: string) => almacen.delete(clave),
      },
      location: { reload },
    };
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', document);
    expect(readLocaleChoice()).toBe('auto');
    expect(odmLocaleHeaders()).toEqual({});
    writeLocaleChoice('fr');
    expect(almacen.get('odm.locale')).toBe('fr');
    expect(cookies.at(-1)).toContain('odm_locale=fr; path=/; max-age=31536000; SameSite=Lax');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(readLocaleChoice()).toBe('fr');
    expect(odmLocaleHeaders()).toEqual({ 'X-Odm-Locale': 'fr' });
    writeLocaleChoice('auto');
    expect(almacen.has('odm.locale')).toBe(false);
    expect(cookies.at(-1)).toContain('odm_locale=; path=/; max-age=0; SameSite=Lax');
    expect(readLocaleChoice()).toBe('auto');
    expect(reload).toHaveBeenCalledTimes(2);
    setServerLocale('fr');
    expect(reload).toHaveBeenCalledTimes(3);
    setServerLocale('fr');
    expect(reload).toHaveBeenCalledTimes(3);
    writeLocaleChoice('es');
    const antes = reload.mock.calls.length;
    setServerLocale('de');
    expect(reload.mock.calls.length).toBe(antes);
    expect(useT()).toBe(useT());
    expect(useTp()).toBe(useTp());
  });
});

describe('requestT por idioma', () => {
  test('elige el catálogo del motor y aplica las correcciones', () => {
    const pedir = (idioma: string) =>
      requestT(new Request('http://mesa.local/', { headers: { 'x-odm-locale': idioma } }));
    const es = leerJson<{ messages: Record<string, string> }>('../../src/lib/i18n/es.json');
    expect(pedir('es').locale).toBe('es');
    expect(pedir('es')('Settings')).toBe(es.messages.Settings);
    for (const idioma of ['fr', 'de', 'zh', 'tr', 'ru']) {
      const fuente = leerJson<{ messages: Record<string, string> }>(`../../src/lib/i18n/${idioma}.json`);
      const t = pedir(idioma);
      expect(t.locale).toBe(idioma);
      expect(t('Settings')).toBe(fuente.messages.Settings);
      expect(t('Settings')).not.toBe(es.messages.Settings);
    }
    const en = pedir('en');
    expect(en.locale).toBe('en');
    expect(en('Theme')).toBe('Appearance');
    expect(en('Settings')).toBe('Settings');
  });
});

function feature(): Feature {
  return {
    id: 'f1',
    name: 'Rasgo',
    nameEn: 'Feature',
    text: 'texto del rasgo',
    form: 'passive',
    actions: [
      {
        id: 'a1',
        name: 'Acción',
        nameEn: 'Action',
        text: 'texto de acción',
        kind: 'other',
        form: 'action',
        costs: [],
      },
    ],
    effects: [
      {
        id: 'e1',
        name: 'Efecto de rasgo',
        nameEn: 'Effect',
        text: 'texto de efecto de rasgo',
        always: false,
        toggle: false,
        statuses: [],
        changes: [],
        when: [],
      },
    ],
  };
}

function adversary(): AdversaryView {
  return {
    id: 'adv1',
    name: 'Bandido',
    type: 'standard',
    text: 'texto de adversario',
    health: 'fresh',
    range: 'melee',
    engaged: [],
    conditions: [
      { id: 'restrained', name: 'Apresado', until: 'Hasta que se quite', from: 'Kael', scene: false },
    ],
    defeated: false,
    fate: null,
    portrait: null,
    difficulty: null,
  };
}

function characterView(): CharacterView {
  const character = makeCharacter({
    id: 'pc1',
    name: 'Kael',
    story: {
      background: [{ q: '¿De dónde vienes?', a: '¿De dónde vienes?' }],
      connections: [{ q: 'Pregunta mía', a: 'mía', withId: null }],
      notes: 'mi historia',
    },
    conditions: [
      { id: 'restrained', name: 'Apresado', until: 'Hasta que se quite', from: 'Kael', scene: false },
    ],
    effects: [
      {
        id: 'ef1',
        name: 'Efecto',
        text: 'texto de efecto',
        from: 'Kael',
        duration: 'scene',
        changes: [],
        when: [],
        stacks: 1,
        vars: {},
      },
    ],
    items: [{ id: 'it1', defId: 'def1', name: 'Espada', qty: 1, note: 'nota mía' }],
  });
  const sheet = {
    attacks: [
      {
        id: 'sword',
        slot: 'primary',
        name: 'Espada',
        trait: 'agility',
        range: 'melee',
        bonus: 2,
        parts: [{ label: 'Agilidad', value: 2 }],
        damage: 'd8',
        damageText: 'd8',
        types: ['physical'],
        features: [feature()],
      },
    ],
    features: [
      {
        origin: 'class',
        sourceId: 'cls',
        sourceName: 'Clase',
        feature: feature(),
        usesLeft: {},
        tokens: null,
      },
    ],
    warnings: ['Aviso de la hoja'],
    breakdown: {
      evasion: [{ label: 'Base', value: 10 }],
      hpMax: [],
      stressMax: [],
      armorMax: [],
      major: [],
      severe: [],
      prof: [],
      agility: [],
      strength: [],
      finesse: [],
      instinct: [],
      presence: [],
      knowledge: [],
    },
    advantageOn: ['Ventaja'],
    disadvantageOn: ['Desventaja'],
  } as unknown as Sheet;
  return { character, sheet };
}

function mesaCon(mensajes: Message[]): TableState {
  const vista = {
    id: 'mesa',
    ownerId: 'u1',
    title: 'La costa',
    code: 'ABCDEF',
    frame: 'libre',
    premise: 'premisa mía',
    avoid: 'evitar mío',
    language: 'es',
    cover: '',
    status: 'playing',
    members: [{ userId: 'u1', name: 'Ana', avatar: null, characterId: 'pc1', lastSeenAt: '' }],
    fear: 1,
    session: { number: 1, lastActivityAt: '' },
    chapter: { number: 1, title: 'capítulo mío' },
    chapters: [],
    scene: {
      id: 's1',
      title: 'escena mía',
      place: 'lugar mío',
      text: 'texto de escena',
      kind: 'exploration',
      image: null,
      environmentId: null,
      adversaries: [adversary()],
      startedAt: '',
    },
    journal: [],
    shortRests: 0,
    countdowns: [
      {
        id: 'cd1',
        name: 'Cuenta',
        now: 1,
        start: 3,
        kind: 'manual',
        loop: false,
        effect: 'algo',
        secret: false,
      },
    ],
    characters: [characterView()],
    turn: {
      spotlight: 'players',
      status: 'error',
      pending: {
        type: 'roll',
        id: 'r1',
        characterId: 'pc1',
        kind: 'action',
        trait: 'agility',
        difficulty: null,
        why: 'porque sí',
        adv: ['Ventaja'],
        dis: [],
        mods: [{ label: 'Agilidad', value: 2 }],
        weaponId: null,
        action: null,
        scale: 1,
        targets: [],
        suggested: ['Sugerencia'],
        helpers: [],
        stakes: null,
        threat: null,
        callId: null,
      },
      queue: [],
      freeMoves: 0,
      activated: [],
      suggestions: ['Sugerencia del DJ'],
      error: 'Se agotó la cuota de prueba',
    },
    version: 1,
    createdAt: '',
    updatedAt: '',
  } as CampaignView;
  return {
    view: vista,
    messages: mensajes,
    hasMore: false,
    live: { id: 'x', text: 'narración viva' },
    connected: true,
    error: null,
    side: 0,
  };
}

function mensajes(): Message[] {
  const base = { userId: null, characterId: null, at: '' };
  return [
    {
      ...base,
      id: 'm1',
      seq: 1,
      kind: 'event',
      text: 'Nota: A',
      data: { type: 'event', icon: 'journal', lines: ['Nota: A'] },
    },
    {
      ...base,
      id: 'm2',
      seq: 2,
      kind: 'event',
      text: 'Nota: B',
      data: { type: 'event', icon: 'journal', lines: ['Nota: B'] },
    },
    {
      ...base,
      id: 'm3',
      seq: 3,
      kind: 'roll',
      text: 'Kael tira',
      characterId: 'pc1',
      data: {
        type: 'duality',
        characterId: 'pc1',
        kind: 'action',
        trait: 'agility',
        why: 'porque sí',
        hope: 5,
        fear: 3,
        hopeDie: 10,
        fearDie: 8,
        extra: null,
        parts: [{ label: 'Agilidad', value: 2 }],
        total: 12,
        difficulty: null,
        outcome: 'success',
        targets: [{ id: 'adv1', name: 'Bandido', hit: true }],
        damage: null,
        lines: ['Bandido marca 2 PV'],
      },
    },
    {
      ...base,
      id: 'm4',
      seq: 4,
      kind: 'player',
      userId: 'u1',
      text: 'lo escribo yo',
      characterId: 'pc1',
      data: null,
    },
    {
      ...base,
      id: 'm5',
      seq: 5,
      kind: 'gm',
      text: 'narración del DJ',
      data: null,
    },
    {
      ...base,
      id: 'm6',
      seq: 6,
      kind: 'aside',
      userId: 'u1',
      text: 'aparte',
      data: null,
    },
  ];
}

describe('la mesa traducida', () => {
  test('vista, avisos y tiradas con catálogo y nombres falsos; lo escrito no se toca', async () => {
    control.lineas.set('Nota: A', 'Note: A');
    control.lineas.set('Nota: B', 'Note: B');
    control.lineas.set('Kael tira', 'Kael rolls');
    control.lineas.set('Bandido marca 2 PV', 'Bandit marks 2 HP');
    control.lineas.set('Se agotó la cuota de prueba', 'Quota exhausted');
    control.valores.set('Agilidad', 'Agilité');
    control.valores.set('Base', 'Base');
    control.valores.set('Ventaja', 'Avantage');
    control.valores.set('Desventaja', 'Désavantage');
    control.valores.set('Rasgo', 'Trait');
    control.valores.set('Acción', 'Action');
    control.valores.set('Efecto', 'Effet');
    control.valores.set('Efecto de rasgo', 'Effet de trait');
    control.valores.set('Clase', 'Classe');
    control.valores.set('Cuenta', 'Compte');
    control.valores.set('Aviso de la hoja', 'Avis de la fiche');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return new Response(
          JSON.stringify({ Bandido: 'Bandit', Espada: 'Épée', Apresado: 'Emprisonné', '¿De dónde vienes?': "D'où viens-tu ?" }),
          { status: 200 },
        );
      }),
    );

    const estado = mesaCon(mensajes());
    traduceEstado(estado);
    await vi.waitFor(() => expect(control.nombres.get('Bandido')).toBe('Bandit'));
    const pedidas = urls.filter((url) => url.includes('/nombres'));
    expect(pedidas).toHaveLength(1);
    expect(pedidas[0]).toContain('/nombres?de=es&a=fr');

    const traducido = traduceEstado(estado);
    expect(traduceEstado(estado)).toBe(traducido);
    expect(urls.filter((url) => url.includes('/nombres'))).toHaveLength(1);

    const vista = traducido.view!;
    expect(vista.premise).toBe('premisa mía');
    expect(vista.avoid).toBe('evitar mío');
    expect(vista.chapter.title).toBe('capítulo mío');
    expect(vista.journal).toBe(estado.view!.journal);
    expect(vista.scene.title).toBe('escena mía');
    expect(vista.scene.place).toBe('lugar mío');
    expect(vista.scene.text).toBe('texto de escena');
    expect(vista.scene.adversaries[0]!.name).toBe('Bandit');
    expect(vista.scene.adversaries[0]!.text).toBe('texto de adversario');
    expect(vista.scene.adversaries[0]!.conditions[0]!.name).toBe('Emprisonné');
    expect(vista.countdowns[0]!.name).toBe('Compte');

    const personaje = vista.characters[0]!;
    expect(personaje.character.name).toBe('Kael');
    expect(personaje.character.story).toEqual({
      background: [{ q: "D'où viens-tu ?", a: '¿De dónde vienes?' }],
      connections: [{ q: 'Pregunta mía', a: 'mía', withId: null }],
      notes: 'mi historia',
    });
    expect(personaje.character.conditions[0]!.name).toBe('Emprisonné');
    expect(personaje.character.items[0]!.name).toBe('Épée');
    expect(personaje.sheet.attacks[0]!.name).toBe('Épée');
    expect(personaje.sheet.attacks[0]!.parts[0]!.label).toBe('Agilité');
    expect(personaje.sheet.attacks[0]!.features[0]!.name).toBe('Trait');
    expect(personaje.sheet.attacks[0]!.features[0]!.text).toBe('texto del rasgo');
    expect(personaje.sheet.attacks[0]!.features[0]!.actions[0]!.name).toBe('Action');
    expect(personaje.sheet.attacks[0]!.features[0]!.actions[0]!.text).toBe('texto de acción');
    expect(personaje.sheet.features[0]!.sourceName).toBe('Classe');
    expect(personaje.sheet.features[0]!.feature.effects[0]!.name).toBe('Effet de trait');
    expect(personaje.sheet.features[0]!.feature.effects[0]!.text).toBe('texto de efecto de rasgo');
    expect(personaje.sheet.breakdown.evasion[0]!.label).toBe('Base');
    expect(personaje.sheet.advantageOn[0]).toBe('Avantage');

    expect(vista.turn.pending).toMatchObject({
      why: 'porque sí',
      adv: ['Avantage'],
      mods: [{ label: 'Agilité' }],
    });
    expect(vista.turn.suggestions).toEqual(['Sugerencia del DJ']);
    expect(vista.turn.error).toBe('Se agotó la cuota de prueba');

    expect(traducido.messages[0]!.text).toBe('Note: A');
    expect(traducido.messages[0]!.data).toMatchObject({ lines: ['Note: A'] });
    expect(traducido.messages[2]!.text).toBe('Kael rolls');
    expect(traducido.messages[2]!.data).toMatchObject({
      why: 'porque sí',
      lines: ['Bandit marks 2 HP'],
      targets: [{ name: 'Bandit' }],
      parts: [{ label: 'Agilité' }],
    });
    expect(traducido.messages[3]).toBe(estado.messages[3]);
    expect(traducido.messages[4]).toBe(estado.messages[4]);
    expect(traducido.messages[5]).toBe(estado.messages[5]);
    expect(traducido.live).toBe(estado.live);
    expect(original(traducido.messages[0]!)).toBe(estado.messages[0]);
    expect(original(traducido.view!)).toBe(estado.view);
  });

  test('si nada cambió devuelve las mismas referencias', () => {
    control.hayQueLeer = true;
    const estado = mesaCon([]);
    estado.view!.language = 'fr';
    // El texto ya está en el idioma de quien lee: nada que cambiar.
    control.valores.clear();
    const vista = estado.view!;
    vista.characters = [];
    vista.scene.adversaries = [];
    vista.countdowns = [];
    vista.turn.pending = null;
    vista.turn.status = 'idle';
    vista.turn.error = null;
    const igual = traduceEstado(estado);
    expect(igual).toBe(estado);
    expect(traduceEstado(estado, null)).toBe(estado);
    const f = feature();
    const efecto = f.effects[0]!;
    const accion = f.actions[0]!;
    expect(traduceFeature(f)).toBe(f);
    expect(traduceEffect(efecto)).toBe(efecto);
    expect(traduceAction(accion)).toBe(accion);
    const hoja = characterView().sheet;
    expect(traduceSheet(hoja)).toBe(hoja);
    const mensaje = mensajes()[3]!;
    expect(traduceMensaje(mensaje)).toBe(mensaje);
  });

  test('juntaNotas reconoce las notas por el original traducido', () => {
    control.lineas.set('Nota: A', 'Note: A');
    control.lineas.set('Nota: B', 'Note: B');
    const estado = mesaCon(mensajes());
    estado.view!.language = 'fr';
    const traducido = traduceEstado(estado);
    expect(traducido.messages[0]!.data).toMatchObject({ lines: ['Note: A'] });
    const unidas = juntaNotas([traducido.messages[0]!, traducido.messages[1]!]);
    expect(unidas).toHaveLength(1);
    expect(unidas[0]!.id).toBe('m1');
    expect(unidas[0]!.seq).toBe(2);
    expect(unidas[0]!.data).toMatchObject({ lines: ['Notas: A; B'] });
  });

  test('el aviso de cuota agotada se compara con el original y se pinta traducido', () => {
    control.lineas.set('Se agotó la cuota de prueba', 'Quota exhausted');
    const estado = mesaCon([]);
    const traducido = traduceEstado(estado);
    const error = traducido.view!.turn.error!;
    expect(error.startsWith('Se agotó la cuota')).toBe(true);
    expect(control.lineas.get(error)).toBe('Quota exhausted');
    expect(error).toBe(estado.view!.turn.error);
  });
});

describe('lista de idioma de la historia', () => {
  test('muestra los siete idiomas y manda language al crear la partida', () => {
    const opciones = opcionesIdioma();
    expect(opciones.map((opcion) => opcion.valor)).toEqual(['es', 'en', 'fr', 'de', 'zh', 'tr', 'ru']);
    expect(opciones.find((opcion) => opcion.valor === 'de')?.etiqueta).toBe('Deutsch');
    const html = renderToStaticMarkup(
      createElement(
        'div',
        null,
        opciones.map((opcion) => createElement('span', { key: opcion.valor }, opcion.etiqueta)),
      ),
    );
    for (const opcion of opciones) expect(html).toContain(opcion.etiqueta);
    const datos = datosNuevaPartida(
      {
        id: 'witherwild',
        name: 'El Bosque Voraz',
        text: '',
        cover: '',
        guide: '',
      },
      '  una idea  ',
      ' arañas ',
      'fr',
    );
    expect(datos).toMatchObject({
      frame: 'witherwild',
      title: 'El Bosque Voraz',
      premise: 'una idea',
      avoid: 'arañas',
      language: 'fr',
    });
    expect(campaignCreateSchema.parse({
      frame: 'witherwild',
      premise: '',
      language: 'fr',
    }).language).toBe('fr');
    expect(campaignCreateSchema.parse({ frame: 'witherwild', premise: '' }).language).toBeUndefined();
    const fuente = readFileSync(
      new URL('../src/web/pages/NuevaPartida.tsx', import.meta.url),
      'utf8',
    );
    expect(fuente).toContain('Idioma de la historia');
    expect(fuente).toContain('En este idioma narra el DJ. Los menús siguen el idioma de cada quien.');
  });
});
