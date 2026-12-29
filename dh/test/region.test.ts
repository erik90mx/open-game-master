import { describe, expect, test } from 'vitest';
import type { CampaignView, ChapterRecord, JournalEntry } from '../src/shared/types.ts';
import { fnv1a, OVERWORLD_HEIGHT, OVERWORLD_WIDTH } from '@/lib/overworld/logic';
import {
  arrive,
  ensureRegion,
  findPlace,
  putPlace,
  regionTerrain,
  toDirection,
  toDistance,
} from '../src/engine/region.ts';
import { closeChapter, markMentions, newScene, note } from '../src/engine/gm-moves.ts';
import { viewOf } from '../src/engine/view.ts';
import { turnMessage } from '../src/gm/context.ts';
import { runTool, toolDefs } from '../src/gm/tools.ts';
import { gameWith } from './dj-base.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function placeNote(id: string, title: string, extra: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id,
    kind: 'place',
    title,
    text: `${title} se ve a lo lejos.`,
    state: '',
    knownBy: '',
    secret: false,
    portrait: null,
    updatedAt: 'now',
    ...extra,
  };
}

describe('región', () => {
  test('ensureRegion es determinista, respeta el marco y migra partidas viejas', () => {
    const a = makePartidaGame([makePc('pc1', 'Kael')]);
    const b = makePartidaGame([makePc('pc1', 'Kael')]);
    delete a.c.region;
    delete b.c.region;
    const notes = [placeNote('n1', 'Hollowmere'), placeNote('n2', 'Bosque de Espinas')];
    a.c.journal = notes.map((entry) => ({ ...entry }));
    b.c.journal = notes.map((entry) => ({ ...entry }));
    a.c.scene.place = 'Hollowmere';
    b.c.scene.place = 'Hollowmere';

    const regionA = ensureRegion(a.c);
    const regionB = ensureRegion(b.c);
    expect(regionA).toEqual(regionB);
    expect(regionA.seed).toBe(fnv1a(`region:${a.c.id}`));
    expect(regionA.params).toEqual({
      seaLevel: 0.5,
      mountains: 0.5,
      forests: 0.5,
      aridity: 0.5,
      coastline: 0.5,
      cold: 0.5,
    });
    expect(regionA.places.map((place) => place.id)).toEqual(['n1', 'n2']);
    expect(regionA.hereId).toBe('n1');
    expect(regionA.places[0]!.visited).toBe(true);
    expect(regionA.places[1]!.visited).toBe(false);
    expect(findPlace(a.c, 'hollowmere')?.id).toBe('n1');
    expect(findPlace(a.c, 'No existe')).toBeNull();

    const terrain = regionTerrain(regionA);
    expect(terrain).toHaveLength(OVERWORLD_WIDTH * OVERWORLD_HEIGHT);
    expect(regionTerrain(regionA)).toBe(terrain);

    const paramsByFrame: Record<string, Record<string, number>> = {
      witherwild: { forests: 0.8, aridity: 0.3 },
      oscura: { mountains: 0.6, cold: 0.6 },
      intriga: { coastline: 0.6 },
      piratas: { seaLevel: 0.72, coastline: 0.8 },
    };
    for (const [frame, expected] of Object.entries(paramsByFrame)) {
      const game = makePartidaGame([makePc('pc1', 'Kael')]);
      delete game.c.region;
      game.c.frame = frame;
      const region = ensureRegion(game.c);
      for (const [key, value] of Object.entries(expected)) {
        expect(region.params[key as keyof typeof region.params]).toBe(value);
      }
    }
  });

  test('putPlace no mueve lo puesto, enlaza en ambos sentidos y respeta el rumbo y el interior', () => {
    const game = makePartidaGame([makePc('pc1', 'Kael')]);
    const c = game.c;
    c.journal.push(
      placeNote('hollow', 'Hollowmere'),
      placeNote('north', 'Torre del Norte'),
      placeNote('inn', 'Hollowmere, posada del Ciervo'),
      placeNote('cellar', 'Sótano de la posada'),
    );
    const hollow = putPlace(c, 'hollow');
    arrive(c, 'hollow');
    const north = putPlace(c, 'north', {
      direction: 'norte',
      distance: 'un día',
      linkFrom: 'hollow',
    });
    expect(north.at.y).toBeLessThan(hollow.at.y);
    expect(north.links).toContain('hollow');
    expect(hollow.links).toContain('north');

    const at = { ...north.at };
    putPlace(c, 'north', {
      direction: 'sur',
      distance: 'varios días',
      linkFrom: 'hollow',
    });
    expect(north.at).toEqual(at);
    expect(north.links.filter((id) => id === 'hollow')).toHaveLength(1);
    expect(hollow.links.filter((id) => id === 'north')).toHaveLength(1);

    const inn = putPlace(c, 'inn', { linkFrom: 'hollow' });
    expect(inn.insideOf).toBe('hollow');
    expect(inn.at).toEqual(hollow.at);
    expect(inn.visited).toBe(false);

    const cellar = putPlace(c, 'cellar', { inside: 'inn' });
    expect(cellar.insideOf).toBe('inn');
    expect(cellar.at).toEqual(inn.at);

    expect(toDirection('noroeste')).toBe('northwest');
    expect(toDirection('norte')).toBe('north');
    expect(toDirection('al norte')).toBe('north');
    expect(toDirection('hacia el noreste')).toBe('northeast');
    expect(toDirection('rumbo al sur')).toBe('south');
    expect(toDirection('norte de Hollowmere')).toBe('north');
    expect(toDirection('desconocido')).toBeNull();
    expect(toDirection('lo que sea')).toBeNull();
    const distances: Array<[string, string | null]> = [
      ['cerca', 'nearby'],
      ['al lado', 'nearby'],
      ['a pocos minutos', 'nearby'],
      ['media hora', 'nearby'],
      ['una hora', 'nearby'],
      ['a unas horas', 'a few hours'],
      ['a dos horas a pie', 'a few hours'],
      ['medio día', 'half a day'],
      ['a medio día de camino', 'half a day'],
      ['un día', 'a day'],
      ['a un día', 'a day'],
      ['una jornada', 'a day'],
      ['varios días', 'several days'],
      ['a dos días de camino', 'several days'],
      ['tres jornadas', 'several days'],
      ['una semana', 'several days'],
      ['lejos', 'several days'],
      ['muy lejos', 'several days'],
      ['desconocido', null],
      ['pronto', null],
    ];
    for (const [phrase, expected] of distances) {
      expect(toDistance(phrase), phrase).toBe(expected);
    }
    expect(() => putPlace(c, 'hollow', { direction: 'desconocido' })).not.toThrow();
  });

  test('newScene crea la nota de lugar, llega y revela una nota secreta sin perder lo oculto', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const c = game.c;
    newScene(game, {
      title: 'Llegada',
      place: 'Hollowmere',
      text: 'Un pueblo de techos bajos.',
      kind: 'exploration',
    });
    const hollow = findPlace(c, 'Hollowmere')!;
    expect(hollow.text).toBe('Un pueblo de techos bajos.');
    expect(hollow.secret).toBe(false);
    expect(hollow.seen).toEqual([1]);
    expect(hollow.createdAt).toBe(game.now);
    expect(c.region?.hereId).toBe(hollow.id);
    expect(c.region?.places.find((place) => place.id === hollow.id)?.visited).toBe(true);
    expect(game.out.filter((draft) => draft.kind === 'event')).toHaveLength(0);

    c.journal.push(
      placeNote('cripta', 'La Cripta', {
        text: 'SECRETO_VIEJO',
        hidden: 'SOLO_DJ_VIEJO',
        secret: true,
      }),
    );
    newScene(game, {
      title: 'Cripta',
      place: 'La Cripta',
      text: 'La cripta se abre ante ustedes.',
      kind: 'exploration',
    });
    const crypt = findPlace(c, 'La Cripta')!;
    expect(crypt.secret).toBe(false);
    expect(crypt.text).toBe('La cripta se abre ante ustedes.');
    expect(crypt.hidden).toContain('SECRETO_VIEJO');
    expect(crypt.hidden).toContain('SOLO_DJ_VIEJO');
    expect(c.region?.hereId).toBe('cripta');
    expect(c.region?.places.find((place) => place.id === 'cripta')?.visited).toBe(true);
  });

  test('notas: metas sin duplicar, trato por personaje e historial, menciones y capítulo', () => {
    const kael = makePc('pc1', 'Kael');
    const nia = makePc('pc2', 'Nia');
    const game = gameWith([kael, nia]);
    const c = game.c;
    note(game, { kind: 'place', title: 'Hollowmere', text: 'Un pueblo.' });
    const hollow = findPlace(c, 'Hollowmere')!;
    arrive(c, hollow.id);

    note(game, {
      kind: 'quest',
      title: 'Recuperar la llave',
      text: 'La llave está en la cámara.',
      goals: ['Hablar con Mira', 'Abrir la cámara'],
      doneGoals: ['Hablar con Mira'],
    });
    const quest = c.journal.find((entry) => entry.title === 'Recuperar la llave')!;
    expect(quest.goals?.map((goal) => [goal.text, goal.done])).toEqual([
      ['Hablar con Mira', true],
      ['Abrir la cámara', false],
    ]);
    note(game, {
      kind: 'quest',
      title: 'Recuperar la llave',
      text: 'La llave está en la cámara.',
      goals: ['Abrir la cámara', 'Volver al pueblo'],
    });
    expect(quest.goals?.map((goal) => goal.text)).toEqual([
      'Hablar con Mira',
      'Abrir la cámara',
      'Volver al pueblo',
    ]);
    note(game, {
      kind: 'quest',
      title: 'Recuperar la llave',
      text: 'La llave está en la cámara.',
      state: 'done',
    });
    expect(quest.goals?.every((goal) => goal.done)).toBe(true);

    note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'La herrera del pueblo.',
      role: 'herrera de Hollowmere',
      bond: { tier: 'cordial', with: ['Kael'], why: 'Le fió unas herramientas.' },
    });
    const mira = c.journal.find((entry) => entry.title === 'Mira')!;
    expect(mira.role).toBe('herrera de Hollowmere');
    expect(mira.placeId).toBe(hollow.id);
    expect(mira.bonds).toHaveLength(1);
    expect(mira.bonds![0]).toMatchObject({
      characterId: 'pc1',
      tier: 'cordial',
      why: 'Le fió unas herramientas.',
    });
    expect(mira.bonds![0]!.history).toHaveLength(1);
    expect(mira.bonds![0]!.history[0]).toMatchObject({ tier: 'cordial', chapter: 1 });

    c.chapter = { number: 2, title: 'Mareas' };
    note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'La herrera del pueblo.',
      bond: { tier: 'friendly', with: ['Kael'], why: 'La ayudaron con los bandidos.' },
    });
    expect(mira.bonds![0]!.tier).toBe('friendly');
    expect(mira.bonds![0]!.history).toHaveLength(2);
    expect(mira.bonds![0]!.history.at(-1)).toMatchObject({ tier: 'friendly', chapter: 2 });
    note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'La herrera del pueblo.',
      bond: { tier: 'friendly', with: ['Kael'], why: 'Sigue agradecida.' },
    });
    expect(mira.bonds![0]!.history).toHaveLength(2);
    expect(mira.bonds![0]!.why).toBe('Sigue agradecida.');

    note(game, {
      kind: 'npc',
      title: 'Hombre del pozo',
      text: 'Callado.',
      bond: { tier: 'wary', why: 'No se fía de nadie.' },
    });
    const well = c.journal.find((entry) => entry.title === 'Hombre del pozo')!;
    expect(well.bonds?.map((bond) => bond.characterId).sort()).toEqual(['pc1', 'pc2']);
    expect(() =>
      note(game, {
        kind: 'npc',
        title: 'Hombre del pozo',
        text: 'Callado.',
        bond: { tier: 'wary', why: '' },
      }),
    ).toThrow(/motivo/);

    markMentions(game, 'Kael saluda a Mira y sigue camino.');
    expect(mira.seen).toContain(2);
    expect(mira.placeId).toBe(hollow.id);
    const before = [...(mira.seen ?? [])];
    markMentions(game, 'Miras al horizonte.');
    expect(mira.seen).toEqual(before);

    note(game, {
      kind: 'npc',
      title: 'Sombra',
      text: 'Nadie sabe su nombre.',
      secret: true,
    });
    const shadow = c.journal.find((entry) => entry.title === 'Sombra')!;
    shadow.seen = [];
    markMentions(game, 'Sombra observa desde el tejado.');
    expect(shadow.seen ?? []).not.toContain(2);

    c.chapters = [
      { number: 1, title: 'Uno', summary: 'RESUMEN_VIEJO', moments: ['m'], closedAt: 'a' },
    ];
    c.chapter.plays = 7;
    const closed = closeChapter(game, {
      title: 'Mareas',
      nextTitle: 'El faro',
      summary: 'RESUMEN_CERRADO',
      moments: ['MOMENTO_UNO', 'MOMENTO_DOS'],
    });
    expect(closed.lines).toEqual(['Comienza el capítulo 3: El faro']);
    expect(c.chapters).toHaveLength(2);
    expect(c.chapters[1]).toMatchObject({
      number: 2,
      title: 'Mareas',
      summary: 'RESUMEN_CERRADO',
      moments: ['MOMENTO_UNO', 'MOMENTO_DOS'],
    });
    expect(c.chapter).toEqual({ number: 3, title: 'El faro', plays: 0 });
    expect(game.out.some((draft) => draft.kind === 'chapter')).toBe(true);
  });

  test('la vista nunca lleva region y oculta el lugar de un PNJ si el lugar es secreto', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const c = game.c;
    c.journal.push(
      placeNote('secreto', 'Lugar Secreto', { secret: true }),
      placeNote('publico', 'Plaza'),
      {
        id: 'npc1',
        kind: 'npc',
        title: 'Mira',
        text: 'Herrera.',
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        placeId: 'secreto',
        updatedAt: 'now',
      },
      {
        id: 'npc2',
        kind: 'npc',
        title: 'Tomas',
        text: 'Tabernero.',
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        placeId: 'publico',
        updatedAt: 'now',
      },
    );
    putPlace(c, 'secreto');
    ensureRegion(c);
    const view = viewOf(c, game.pcs, game.ix) as CampaignView & { region?: unknown };
    expect('region' in view).toBe(false);
    const json = JSON.stringify(view);
    expect(json).not.toContain('Lugar Secreto');
    expect(json).not.toContain('"region"');
    const mira = view.journal.find((entry) => entry.title === 'Mira')!;
    expect(mira.placeId).toBeNull();
    const tomas = view.journal.find((entry) => entry.title === 'Tomas')!;
    expect(tomas.placeId).toBe('publico');
  });

  test('herramientas del DJ: español, listas, trato, metas, lugar y capítulo', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael], [1, 2, 3, 4, 5, 6]);
    const tools = toolDefs(game);
    const sceneTool = tools.find((tool) => tool.name === 'escena')!;
    const noteTool = tools.find((tool) => tool.name === 'anotar')!;
    const chapterTool = tools.find((tool) => tool.name === 'cerrar_capitulo')!;
    const sceneProps = (sceneTool.parameters as { properties: Record<string, unknown>; required: string[] }).properties;
    expect(Object.keys(sceneProps)).toEqual(expect.arrayContaining(['dentro_de', 'rumbo', 'distancia']));
    const noteProps = (noteTool.parameters as {
      properties: Record<string, {
        enum?: string[];
        properties?: Record<string, { enum?: string[] }>;
        required?: string[];
      }>;
      required: string[];
    }).properties;
    expect(Object.keys(noteProps)).toEqual(
      expect.arrayContaining([
        'metas',
        'metas_cumplidas',
        'papel',
        'trato',
        'dentro_de',
        'rumbo',
        'distancia',
      ]),
    );
    expect(noteProps).not.toHaveProperty('trato_con');
    expect(noteProps).not.toHaveProperty('trato_motivo');
    expect(noteProps.trato!.required).toEqual(['nivel', 'motivo']);
    expect(noteProps.trato!.properties!.nivel!.enum).toEqual([
      'hostil',
      'antipatia',
      'recelo',
      'neutral',
      'cordial',
      'amistad',
      'confianza',
      'devocion',
    ]);
    const chapterProps = chapterTool.parameters as { properties: Record<string, unknown>; required: string[] };
    expect(chapterProps.required).toEqual(['titulo_nuevo', 'resumen', 'momentos']);
    expect(Object.keys(chapterProps.properties)).toContain('titulo');
    for (const tool of tools) {
      expect(tool.description).not.toContain('\n');
      expect(tool.description.toLowerCase()).toContain('no la uses');
    }

    const missing = runTool(game, {
      id: 'c-missing',
      name: 'cerrar_capitulo',
      arguments: JSON.stringify({ titulo_nuevo: 'Después', momentos: ['Uno.', 'Dos.'] }),
    });
    expect(missing.failed).toBe(true);
    expect(missing.result).toMatch(/resumen/i);

    runTool(game, {
      id: 'e1',
      name: 'escena',
      arguments: JSON.stringify({
        titulo: 'La posada',
        lugar: 'Hollowmere',
        descripcion: 'Una plaza con pozo.',
        tipo: 'social',
      }),
    });
    const hollow = findPlace(game.c, 'Hollowmere')!;
    expect(game.c.region?.hereId).toBe(hollow.id);

    runTool(game, {
      id: 'e2',
      name: 'escena',
      arguments: JSON.stringify({
        titulo: 'La posada',
        lugar: 'Hollowmere, posada del Ciervo',
        descripcion: 'Huele a pan y cerveza.',
        tipo: 'social',
        dentro_de: 'Hollowmere',
      }),
    });
    const inn = findPlace(game.c, 'Hollowmere, posada del Ciervo')!;
    expect(inn.kind).toBe('place');
    expect(game.c.region?.places.find((place) => place.id === inn.id)?.insideOf).toBe(hollow.id);

    runTool(game, {
      id: 'a1',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'mision',
        titulo: 'La llave',
        texto: 'Hay que encontrarla.',
        metas: 'Buscar en el sótano; Hablar con Mira',
        metas_cumplidas: 'Hablar con Mira',
      }),
    });
    const quest = game.c.journal.find((entry) => entry.title === 'La llave')!;
    expect(quest.goals?.map((goal) => [goal.text, goal.done])).toEqual([
      ['Buscar en el sótano', false],
      ['Hablar con Mira', true],
    ]);

    runTool(game, {
      id: 'a2',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'pnj',
        titulo: 'Mira',
        texto: 'Herrera del pueblo.',
        papel: 'herrera de Hollowmere',
        trato: { nivel: 'amistad', con: 'Kael', motivo: 'Le salvó la forja.' },
      }),
    });
    const mira = game.c.journal.find((entry) => entry.title === 'Mira')!;
    expect(mira.role).toBe('herrera de Hollowmere');
    expect(mira.placeId).toBe(inn.id);
    expect(mira.bonds?.[0]).toMatchObject({
      characterId: 'pc1',
      tier: 'friendly',
      why: 'Le salvó la forja.',
    });

    game.c.chapter = { number: 1, title: '' };
    const closed = runTool(game, {
      id: 'cap1',
      name: 'cerrar_capitulo',
      arguments: JSON.stringify({
        titulo_nuevo: 'El faro',
        resumen: 'El grupo encontró la llave. Ahora mira al mar.',
        momentos: 'La puerta se abrió. Mira brindó por ellos.',
        titulo: 'La llave',
      }),
    });
    expect(closed.failed).toBeUndefined();
    expect(closed.result).toContain('Comienza el capítulo 2: El faro');
    expect(game.c.chapters?.[0]).toMatchObject({
      number: 1,
      title: 'La llave',
      summary: 'El grupo encontró la llave. Ahora mira al mar.',
    });
    expect(game.c.chapters?.[0]!.moments).toEqual(['La puerta se abrió.', 'Mira brindó por ellos.']);
  });

  test('contexto: lugar actual, lugares conocidos, papel, trato, metas y capítulos recientes', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael], [1, 2, 3, 4, 5, 6]);
    const c = game.c;
    note(game, { kind: 'place', title: 'Hollowmere', text: 'Un pueblo.' });
    const hollow = findPlace(c, 'Hollowmere')!;
    arrive(c, hollow.id);
    note(game, {
      kind: 'place',
      title: 'Hollowmere, posada del Ciervo',
      text: 'Una posada.',
      inside: 'Hollowmere',
    });
    const inn = findPlace(c, 'Hollowmere, posada del Ciervo')!;
    arrive(c, inn.id);
    note(game, { kind: 'place', title: 'Bosque de Espinas', text: 'Un bosque.' });
    note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'Lleva el martillo de su madre.',
      role: 'herrera de Hollowmere',
      bond: { tier: 'close', with: ['Kael'], why: 'Confía en él.' },
    });
    note(game, {
      kind: 'quest',
      title: 'La llave',
      text: 'Está en el sótano.',
      goals: ['Bajar al sótano'],
      doneGoals: ['Hablar con Mira'],
    });
    c.chapters = [1, 2, 3, 4].map<ChapterRecord>((number) => ({
      number,
      title: `Capítulo ${number}`,
      summary: `RESUMEN_${number}`,
      moments: [`MOMENTO_${number}`],
      closedAt: 'now',
    }));
    const prompt = turnMessage(game, 'Hablo con Mira.', '').content;
    expect(prompt).toContain('Están en: Hollowmere, posada del Ciervo (dentro de Hollowmere).');
    expect(prompt).toContain('Lugares conocidos:');
    expect(prompt).toContain('Hollowmere (visitado)');
    expect(prompt).toContain('sin visitar');
    expect(prompt).toContain('Papel: herrera de Hollowmere.');
    expect(prompt).toContain('Trato: Kael: confianza (Confía en él.)');
    expect(prompt).toContain('[x] Hablar con Mira');
    expect(prompt).toContain('[ ] Bajar al sótano');
    expect(prompt).toContain('Capítulos cerrados:');
    expect(prompt).not.toContain('RESUMEN_1');
    expect(prompt).toContain('RESUMEN_2');
    expect(prompt).toContain('RESUMEN_3');
    expect(prompt).toContain('RESUMEN_4');
  });


  test('trato compartido: note dice el grado en español y las herramientas aceptan sinónimos', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const result = note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'Herrera.',
      bond: { tier: 'friendly', with: ['Kael'], why: 'Le fía herramientas.' },
    });
    expect(result.guide).toContain('amistad');
    expect(result.guide).not.toContain('friendly');

    const tool = runTool(game, {
      id: 'trato-sinonimo',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'pnj',
        titulo: 'Tomas',
        texto: 'Tabernero.',
        trato: { nivel: 'enemistad', con: 'Kael', motivo: 'Le culpa de una pelea.' },
      }),
    });
    expect(tool.failed).toBeUndefined();
    const tomas = game.c.journal.find((entry) => entry.title === 'Tomas')!;
    expect(tomas.bonds?.[0]?.tier).toBe('hostile');
    expect(tool.result).toContain('hostil');
  });

  test('putPlace no acepta como contenedor un lugar que ya está dentro de él', () => {
    const game = makePartidaGame([makePc('pc1', 'Kael')]);
    const c = game.c;
    c.journal.push(
      placeNote('a', 'Aldea'),
      placeNote('b', 'Casa'),
      placeNote('c', 'Sótano'),
    );
    const a = putPlace(c, 'a');
    const b = putPlace(c, 'b', { inside: 'a' });
    const cellar = putPlace(c, 'c', { inside: 'b' });
    expect(b.insideOf).toBe('a');
    expect(cellar.insideOf).toBe('b');

    putPlace(c, 'a', { inside: 'b' });
    expect(a.insideOf).toBeNull();
    putPlace(c, 'a', { inside: 'c' });
    expect(a.insideOf).toBeNull();
  });

  test('markMentions reconoce un nombre único con mayúscula y solo mueve el lugar con diálogo', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const c = game.c;
    note(game, { kind: 'place', title: 'Hollowmere', text: 'Un pueblo.' });
    const hollow = findPlace(c, 'Hollowmere')!;
    arrive(c, hollow.id);
    note(game, { kind: 'place', title: 'Bosque', text: 'Un bosque.' });
    const forest = findPlace(c, 'Bosque')!;

    note(game, { kind: 'npc', title: 'Maren Dusk', text: 'Cazadora.' });
    const maren = c.journal.find((entry) => entry.title === 'Maren Dusk')!;
    expect(maren.placeId).toBe(hollow.id);
    arrive(c, forest.id);

    c.chapter = { number: 2, title: 'Dos' };
    markMentions(game, 'Maren Dusk observa el fuego.');
    expect(maren.seen).toContain(2);
    expect(maren.placeId).toBe(hollow.id);

    c.chapter = { number: 3, title: 'Tres' };
    markMentions(game, 'Maren sonríe.');
    expect(maren.seen).toContain(3);
    expect(maren.placeId).toBe(hollow.id);

    c.chapter = { number: 4, title: 'Cuatro' };
    markMentions(game, 'maren sonríe.');
    expect(maren.seen).not.toContain(4);

    c.chapter = { number: 5, title: 'Cinco' };
    markMentions(game, 'Maren Dusk observa.\n\n—Hola —dice alguien.');
    expect(maren.seen).toContain(5);
    expect(maren.placeId).toBe(hollow.id);

    c.chapter = { number: 6, title: 'Seis' };
    markMentions(game, '—Maren Dusk, ven —dice.');
    expect(maren.seen).toContain(6);
    expect(maren.placeId).toBe(forest.id);

    note(game, { kind: 'npc', title: 'Nuevo', text: 'Forastero.' });
    const nuevo = c.journal.find((entry) => entry.title === 'Nuevo')!;
    nuevo.placeId = null;
    c.chapter = { number: 7, title: 'Siete' };
    markMentions(game, 'Nuevo observa.');
    expect(nuevo.seen).toContain(7);
    expect(nuevo.placeId).toBe(forest.id);

    note(game, { kind: 'npc', title: 'Maren Sol', text: 'Otra cazadora.' });
    const sol = c.journal.find((entry) => entry.title === 'Maren Sol')!;
    const seenMaren = [...(maren.seen ?? [])];
    const seenSol = [...(sol.seen ?? [])];
    c.chapter = { number: 8, title: 'Ocho' };
    markMentions(game, 'Maren observa.');
    expect(maren.seen).toEqual(seenMaren);
    expect(sol.seen).toEqual(seenSol);
  });

  test('note de un PNJ usa inside o hereId al crearse y solo cambia con inside al actualizarse', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const c = game.c;
    note(game, { kind: 'place', title: 'Hollowmere', text: 'Un pueblo.' });
    const hollow = findPlace(c, 'Hollowmere')!;
    arrive(c, hollow.id);
    note(game, {
      kind: 'place',
      title: 'Hollowmere, posada del Ciervo',
      text: 'Una posada.',
      inside: 'Hollowmere',
    });
    const inn = findPlace(c, 'Hollowmere, posada del Ciervo')!;

    note(game, { kind: 'npc', title: 'Mira', text: 'Herrera.' });
    const mira = c.journal.find((entry) => entry.title === 'Mira')!;
    expect(mira.placeId).toBe(hollow.id);

    note(game, { kind: 'npc', title: 'Tomas', text: 'Tabernero.', inside: 'Hollowmere, posada del Ciervo' });
    const tomas = c.journal.find((entry) => entry.title === 'Tomas')!;
    expect(tomas.placeId).toBe(inn.id);

    note(game, { kind: 'npc', title: 'Nora', text: 'Viajera.', inside: 'Lugar que no existe' });
    const nora = c.journal.find((entry) => entry.title === 'Nora')!;
    expect(nora.placeId).toBe(hollow.id);

    note(game, { kind: 'place', title: 'Bosque', text: 'Un bosque.' });
    const forest = findPlace(c, 'Bosque')!;
    arrive(c, forest.id);

    note(game, { kind: 'npc', title: 'Mira', text: 'Herrera.' });
    expect(mira.placeId).toBe(hollow.id);
    note(game, { kind: 'npc', title: 'Mira', text: 'Herrera.', inside: 'Bosque' });
    expect(mira.placeId).toBe(forest.id);
  });

  test('Lugares conocidos prioriza los enlazados al actual, luego los más recientes y sin repetir el actual', () => {
    const kael = makePc('pc1', 'Kael');
    const game = gameWith([kael]);
    const c = game.c;
    const noteAt = (id: string, title: string, updatedAt: string): JournalEntry =>
      placeNote(id, title, { updatedAt });
    c.journal = [
      noteAt('actual', 'Actual', '2024-01-01'),
      noteAt('link1', 'Enlazado Uno', '2024-01-02'),
      noteAt('link2', 'Enlazado Dos', '2024-01-03'),
      noteAt('old', 'Viejo', '2024-01-04'),
      noteAt('new', 'Nuevo', '2024-01-06'),
      noteAt('mid', 'Medio', '2024-01-05'),
    ];
    const place = (id: string, links: string[] = [], visited = false) => ({
      id,
      at: { x: 1, y: 1 },
      insideOf: null,
      links,
      visited,
    });
    c.region = {
      seed: 1,
      params: { seaLevel: 0.5, mountains: 0.5, forests: 0.5, aridity: 0.5, coastline: 0.5, cold: 0.5 },
      hereId: 'actual',
      places: [
        place('actual', ['link1', 'link2'], true),
        place('link1', ['actual'], true),
        place('link2', ['actual']),
        place('old'),
        place('new'),
        place('mid'),
      ],
    };
    const prompt = turnMessage(game, 'Miro alrededor.', '').content;
    const line = prompt.split('\n').find((entry) => entry.startsWith('Lugares conocidos:'))!;
    expect(line).toContain('Enlazado Uno (visitado)');
    expect(line).toContain('Enlazado Dos (sin visitar)');
    expect(line).not.toContain('Actual');
    expect(line.indexOf('Enlazado Uno')).toBeLessThan(line.indexOf('Nuevo'));
    expect(line.indexOf('Enlazado Dos')).toBeLessThan(line.indexOf('Nuevo'));
    expect(line.indexOf('Nuevo')).toBeLessThan(line.indexOf('Medio'));
    expect(line.indexOf('Medio')).toBeLessThan(line.indexOf('Viejo'));

    for (let index = 0; index < 10; index += 1) {
      const id = `extra${index}`;
      c.journal.push(noteAt(id, `Extra ${index}`, '2023-01-01'));
      c.region.places.push(place(id));
    }
    const many = turnMessage(game, 'Miro alrededor.', '').content;
    const manyLine = many.split('\n').find((entry) => entry.startsWith('Lugares conocidos:'))!;
    expect(manyLine.split(', ')).toHaveLength(12);
    expect(manyLine).not.toContain('Actual');
  });
  test('historia real: el muelle anotado dentro de Vado Tuerto se une y el pueblo queda visitado', () => {
    const game = gameWith([makePc('pc1', 'Kael')]);
    const c = game.c;
    newScene(game, {
      title: 'El muelle',
      place: 'El Muelle de la Sal',
      text: 'Huele a sal y a pescado.',
      kind: 'exploration',
    });
    const muelleNote = findPlace(c, 'El Muelle de la Sal')!;
    const muelle = c.region!.places.find((place) => place.id === muelleNote.id)!;
    const at = { ...muelle.at };
    expect(muelle.visited).toBe(true);

    note(game, { kind: 'place', title: 'Vado Tuerto', text: 'Un pueblo de tejados bajos.' });
    const vadoNote = findPlace(c, 'Vado Tuerto')!;
    const vado = c.region!.places.find((place) => place.id === vadoNote.id)!;
    expect(vado.visited).toBe(false);
    expect(vado.links).toContain(muelle.id);

    note(game, {
      kind: 'place',
      title: 'El Muelle de la Sal',
      text: 'El muelle del pueblo.',
      inside: 'Vado Tuerto',
    });
    expect(muelle.insideOf).toBe(vado.id);
    expect(muelle.at).toEqual(at);
    expect(vado.at).toEqual(at);
    expect(muelle.links).not.toContain(vado.id);
    expect(vado.links).not.toContain(muelle.id);
    expect(muelle.visited).toBe(true);
    expect(vado.visited).toBe(true);

    newScene(game, {
      title: 'El Paso',
      place: 'El Paso de la Culebra',
      text: 'Viento frío entre los riscos.',
      kind: 'travel',
      direction: 'norte',
      distance: 'a unas horas',
    });
    const pasoNote = findPlace(c, 'El Paso de la Culebra')!;
    const paso = c.region!.places.find((place) => place.id === pasoNote.id)!;
    expect(paso.at.y).toBeLessThan(at.y);
    expect(muelle.at).toEqual(at);
    expect(vado.at).toEqual(at);
    expect(c.region!.hereId).toBe(paso.id);
  });

  test('dar contenedor mueve el lado correcto con su interior y quita los caminos', () => {
    const containerGame = gameWith([makePc('pc1', 'Kael')]);
    newScene(containerGame, {
      title: 'Muelle',
      place: 'Muelle',
      text: 'Aguas quietas.',
      kind: 'exploration',
    });
    const c = containerGame.c;
    const muelle = findPlace(c, 'Muelle')!;
    const punto = { ...c.region!.places.find((place) => place.id === muelle.id)!.at };
    note(containerGame, { kind: 'place', title: 'Vado', text: 'Pueblo.' });
    const vado = findPlace(c, 'Vado')!;
    note(containerGame, {
      kind: 'place',
      title: 'Plaza',
      text: 'La plaza.',
      inside: 'Vado',
    });
    const plaza = findPlace(c, 'Plaza')!;
    note(containerGame, {
      kind: 'place',
      title: 'Muelle',
      text: 'El muelle del pueblo.',
      inside: 'Vado',
    });
    const places = c.region!.places;
    expect(places.find((place) => place.id === vado.id)!.at).toEqual(punto);
    expect(places.find((place) => place.id === plaza.id)!.at).toEqual(punto);
    expect(places.find((place) => place.id === muelle.id)!.at).toEqual(punto);
    expect(places.find((place) => place.id === plaza.id)!.insideOf).toBe(vado.id);
    expect(places.find((place) => place.id === vado.id)!.links).not.toContain(muelle.id);

    const innerGame = gameWith([makePc('pc1', 'Kael')]);
    newScene(innerGame, { title: 'Plaza', place: 'Plaza', text: 'Pueblo.', kind: 'exploration' });
    const ic = innerGame.c;
    const plazaVisitada = findPlace(ic, 'Plaza')!;
    const atPlaza = { ...ic.region!.places.find((place) => place.id === plazaVisitada.id)!.at };
    note(innerGame, { kind: 'place', title: 'Cuarto', text: 'Un cuarto.' });
    note(innerGame, { kind: 'place', title: 'Baúl', text: 'Un baúl.', inside: 'Cuarto' });
    const cuarto = findPlace(ic, 'Cuarto')!;
    const baul = findPlace(ic, 'Baúl')!;
    const oldCuarto = ic.region!.places.find((place) => place.id === cuarto.id)!;
    expect(oldCuarto.at).not.toEqual(atPlaza);
    note(innerGame, { kind: 'place', title: 'Cuarto', text: 'Un cuarto.', inside: 'Plaza' });
    const innerPlaces = ic.region!.places;
    expect(innerPlaces.find((place) => place.id === cuarto.id)!.at).toEqual(atPlaza);
    expect(innerPlaces.find((place) => place.id === baul.id)!.at).toEqual(atPlaza);
    expect(innerPlaces.find((place) => place.id === plazaVisitada.id)!.at).toEqual(atPlaza);
    expect(innerPlaces.find((place) => place.id === cuarto.id)!.visited).toBe(false);
    expect(innerPlaces.find((place) => place.id === cuarto.id)!.links).not.toContain(plazaVisitada.id);
  });

  test('nunca hay camino entre contenido y contenedor a ningún nivel y arrive visita los abuelos', () => {
    const game = gameWith([makePc('pc1', 'Kael')]);
    const c = game.c;
    c.journal.push(
      placeNote('aldea', 'Aldea'),
      placeNote('casa', 'Casa'),
      placeNote('sotano', 'Sótano'),
      placeNote('cripta', 'Cripta'),
    );
    const aldea = putPlace(c, 'aldea');
    const casa = putPlace(c, 'casa', { inside: 'aldea' });
    const sotano = putPlace(c, 'sotano', { inside: 'casa' });
    expect(casa.insideOf).toBe('aldea');
    expect(sotano.insideOf).toBe('casa');
    expect(casa.links).not.toContain('aldea');
    expect(sotano.links).not.toContain('casa');
    expect(sotano.links).not.toContain('aldea');

    putPlace(c, 'sotano', { linkFrom: 'aldea' });
    const cripta = putPlace(c, 'cripta', { inside: 'sotano', linkFrom: 'aldea' });
    expect(cripta.links).not.toContain('aldea');
    expect(cripta.links).not.toContain('sotano');
    expect(cripta.links).not.toContain('casa');
    expect(sotano.links).not.toContain('aldea');

    arrive(c, 'cripta');
    for (const id of ['aldea', 'casa', 'sotano', 'cripta']) {
      expect(c.region!.places.find((place) => place.id === id)!.visited, id).toBe(true);
    }
    expect(aldea.visited).toBe(true);
  });

  test('trato neutral nuevo se ignora, ya existente se guarda y el texto suelto enseña la forma', () => {
    const game = gameWith([makePc('pc1', 'Kael')]);
    const c = game.c;
    const neutralNew = runTool(game, {
      id: 'trato-neutral-nuevo',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'pnj',
        titulo: 'Mira',
        texto: 'Herrera.',
        trato: { nivel: 'neutral', motivo: 'Aún no la conocen.' },
      }),
    });
    expect(neutralNew.failed).toBeUndefined();
    const mira = c.journal.find((entry) => entry.title === 'Mira')!;
    expect(mira.bonds ?? []).toHaveLength(0);
    expect(neutralNew.result).not.toContain('Trato:');

    const loose = runTool(game, {
      id: 'trato-texto',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'pnj',
        titulo: 'Tomas',
        texto: 'Tabernero.',
        trato: 'cordial',
      }),
    });
    expect(loose.failed).toBe(true);
    expect(loose.result).toContain('nivel');
    expect(loose.result).toContain('motivo');
    expect(loose.result).toContain('con');
    expect(c.journal.some((entry) => entry.title === 'Tomas')).toBe(false);

    note(game, {
      kind: 'npc',
      title: 'Mira',
      text: 'Herrera.',
      bond: { tier: 'cordial', with: ['Kael'], why: 'Le fió herramientas.' },
    });
    const backToNeutral = runTool(game, {
      id: 'trato-neutral-viejo',
      name: 'anotar',
      arguments: JSON.stringify({
        tipo: 'pnj',
        titulo: 'Mira',
        texto: 'Herrera.',
        trato: { nivel: 'neutral', con: ['Kael'], motivo: 'Discutieron por el precio.' },
      }),
    });
    expect(backToNeutral.failed).toBeUndefined();
    expect(mira.bonds?.[0]).toMatchObject({
      tier: 'neutral',
      why: 'Discutieron por el precio.',
    });
    expect(mira.bonds?.[0]?.history).toHaveLength(2);
  });

  test('newScene pide cerrar capítulo desde 5 jugadas solo en la guía del DJ', () => {
    const game = gameWith([makePc('pc1', 'Kael')]);
    const c = game.c;
    c.chapter.plays = 4;
    const four = newScene(game, { title: 'Cuatro', text: 'Sigue la calma.', kind: 'exploration' });
    expect(four.guide).not.toContain('ciérrala ahora con cerrar_capitulo');
    c.chapter.plays = 5;
    const five = newScene(game, { title: 'Cinco', text: 'Termina una parte.', kind: 'exploration' });
    expect(five.guide).toContain(
      'Si con esto terminó una parte de la historia, ciérrala ahora con cerrar_capitulo.',
    );
    expect(five.lines.join('\n')).not.toContain('ciérrala ahora');
    expect(game.out.map((draft) => draft.text ?? '').join('\n')).not.toContain('ciérrala ahora');
  });

});
