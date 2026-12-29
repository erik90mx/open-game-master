import { describe, expect, test } from 'vitest';
import type { Idioma } from '../src/idiomas/idioma.ts';
import { bloqueIdioma, nombresPropios, recordatorioIdioma } from '../src/gm/idioma.ts';
import { cleanProse, dropEcho, spokenRoll } from '../src/gm/prose.ts';
import { repeated } from '../src/gm/variety.ts';
import { loadPrompt, systemPrompt, turnMessage } from '../src/gm/context.ts';
import { createTurns } from '../src/gm/turn.ts';
import { scriptedLlm } from '../src/gm/llm.ts';
import { prepareCampaign } from '../src/gm/prepare.ts';
import { updateSuggestions } from '../src/gm/suggest.ts';
import { updateMemory } from '../src/gm/memory.ts';
import { suggestCharacter } from '../src/gm/helper.ts';
import { indexContent } from '../src/engine/content.ts';
import { makePartidaPack, makePc } from './motor-partida-fixture.ts';
import { createFakeBase, gameWith } from './dj-base.ts';
import type { Message } from '../src/shared/types.ts';

const ID = 'camp1';

function setup(language: Idioma = 'es') {
  const pc = makePc('pc1', 'Kael');
  const game = gameWith([pc], [9, 4, 8, 3, 7, 2, 6, 1, 5, 10, 11, 12]);
  game.c.language = language;
  game.c.title = 'El faro';
  const base = createFakeBase(game);
  return { pc, game, base };
}

function message(seq: number, partial: Partial<Message> & Pick<Message, 'kind' | 'text'>): Message {
  return {
    id: `m${seq}`,
    seq,
    userId: null,
    characterId: null,
    data: null,
    at: 'now',
    ...partial,
  };
}

describe('bloque de idioma', () => {
  test('en español no hay bloque ni recordatorio', () => {
    expect(bloqueIdioma('es')).toBe('');
    expect(recordatorioIdioma('es')).toBe('');
  });

  test('inglés, chino y ruso llevan idioma, notas, claves y palabras del juego', () => {
    const en = bloqueIdioma('en');
    expect(en).toContain('la historia va en inglés');
    expect(en).toContain('"you"');
    expect(en).toContain('claves, ids y valores fijos');
    expect(en).toContain('[Mesa], [Tirada] y [Escena]');
    expect(en).toContain('tuteo, regionalismos, muletillas, ejemplos');
    expect(en).toContain('Esperanza = Hope');
    expect(en).toContain('Miedo = Fear');
    expect(en).toContain('Estrés = Stress');
    expect(en).toContain('PV = Hit Point');
    expect(en).toContain('Agilidad = Agility');
    expect(en).toContain('Conocimiento = Knowledge');
    expect(en).toContain('cuerpo a cuerpo = Melee');
    expect(en).toContain('éxito crítico = critical success');
    expect(en).toContain('Dificultad = Difficulty');
    expect(en).toContain('Experiencia = Experience');
    expect(en).toContain('descanso corto = short rest');
    expect(en).toContain('descanso largo = long rest');

    const zh = bloqueIdioma('zh');
    expect(zh).toContain('la historia va en chino simplificado');
    expect(zh).toContain('Esperanza = 希望');
    expect(zh).toContain('Miedo = 恐惧');
    expect(zh).toContain('PV = 生命点');
    expect(zh).toContain('Dificultad = 难度');
    expect(zh).toContain('Experiencia = 经历');

    const ru = bloqueIdioma('ru');
    expect(ru).toContain('la historia va en ruso');
    expect(ru).toContain('Esperanza = Надежда');
    expect(ru).toContain('Miedo = Страх');
    expect(ru).toContain('PV = ПЗ');
    expect(ru).toContain('Agilidad = Проворность');
    expect(ru).toContain('Dificultad = Сложность');
  });

  test('nombresPropios pide escritura solo en chino y ruso', () => {
    expect(nombresPropios('zh')).toContain('escritura china');
    expect(nombresPropios('ru')).toContain('escritura rusa');
    for (const idioma of ['es', 'en', 'fr', 'de', 'tr'] as const) {
      expect(nombresPropios(idioma)).toBeNull();
    }
  });

  test('recordatorio es una línea con el idioma', () => {
    for (const idioma of ['en', 'zh', 'ru'] as const) {
      const line = recordatorioIdioma(idioma);
      expect(line).not.toContain('\n');
      expect(line).toContain(bloqueIdioma(idioma).split('\n')[1]!.match(/va en ([^.]+)/)![1]!);
    }
  });
});

describe('prompts en el idioma de la partida', () => {
  test('en español systemPrompt y turnMessage quedan como antes', () => {
    const { game } = setup('es');
    const system = systemPrompt(game);
    expect(system).toContain(loadPrompt('sistema'));
    expect(system).not.toContain('# Idioma de la historia');
    expect(system.indexOf('# Esta campaña')).toBeGreaterThan(system.indexOf(loadPrompt('sistema')));
    const turn = turnMessage(game, 'Miro.', '').content;
    expect(turn).toContain('[JUGADA]\nMiro.');
    expect(turn.endsWith('\n\n[VOZ]')).toBe(false);
    expect(turn).not.toContain('Recuerda:');
  });

  test('systemPrompt pone el bloque antes de Esta campaña y turnMessage termina con el recordatorio', () => {
    for (const idioma of ['en', 'zh', 'ru'] as const) {
      const { game } = setup(idioma);
      const system = systemPrompt(game);
      const at = system.indexOf(bloqueIdioma(idioma));
      expect(at).toBeGreaterThan(system.indexOf(loadPrompt('sistema')));
      expect(at).toBeLessThan(system.indexOf('# Esta campaña'));
      const turn = turnMessage(game, 'Miro.', '').content;
      expect(turn.endsWith(recordatorioIdioma(idioma))).toBe(true);
      expect(turn).toContain('Nombres libres para PNJ nuevos:');
    }
  });

  test('en chino y ruso pide nombres con la escritura del idioma', () => {
    const zh = turnMessage(setup('zh').game, 'Miro.', '').content;
    expect(zh).toContain('escritura china');
    expect(zh).toContain('caracteres chinos');
    expect(zh).not.toMatch(/Nombres libres para PNJ nuevos: (?:Alba|Bruno|Clara)/);

    const ru = turnMessage(setup('ru').game, 'Miro.', '').content;
    expect(ru).toContain('escritura rusa');
    expect(ru).toContain('cirílico');
  });
});

describe('filtros de prosa por idioma', () => {
  test('en español se mantienen los filtros de siempre', () => {
    expect(spokenRoll('Tira Agilidad, dificultad 12.').asked).toBe(true);
    expect(cleanProse('La puerta cruje. 你好 <tag>')).toBe('La puerta cruje.');
    expect(repeated(['Mira la puerta con calma.', 'Mira la puerta otra vez.', 'Mira la puerta por favor.'], [])).not.toEqual([]);
  });

  test('en otros idiomas no se aplican los filtros españoles y se respeta su escritura', () => {
    const zh = '门吱呀一声开了。 “谁在那里？” 玛拉问。\n—别动 —她低声说。';
    expect(cleanProse(zh, { idioma: 'zh' })).toBe(zh);
    expect(cleanProse('«Кто там?» —спросила Мара. „Так“', { idioma: 'ru' })).toBe(
      '«Кто там?» —спросила Мара. „Так“',
    );
    expect(cleanProse('**Hola** *mundo', { idioma: 'en' })).toBe('**Hola** mundo');
    expect(cleanProse('Pedir_tirada({"personajes":["Kael"]}) Hola.', { idioma: 'en' })).toBe('Hola.');
    expect(cleanProse('  Quoi ! Où es-tu ? — Ici : regarde ; vite.  ', { idioma: 'fr' })).toBe(
      'Quoi ! Où es-tu ? — Ici : regarde ; vite.',
    );
    expect(spokenRoll('Roll Agility, difficulty 12.')).toEqual({
      text: 'Roll Agility, difficulty 12.',
      asked: false,
      phrases: [],
    });
    const input = '—I open the door slowly and look inside with care.';
    expect(dropEcho(`The fog lifts.\n\n${input}\n\nThe wind blows.`, input)).toBe(
      'The fog lifts.\n\nThe wind blows.',
    );
  });

  test('un turno falso en inglés, chino y ruso llega completo con diálogos y comillas', async () => {
    const cases: Array<[Idioma, string]> = [
      ['en', 'The door creaks open. "Who goes there?" asks Mara.\n—Stay back —she whispers.'],
      ['zh', '门吱呀一声开了。 “谁在那里？” 玛拉问。\n—别动 —她低声说。'],
      ['ru', 'Дверь скрипнула. «Кто там?» —спросила Мара.\n—Назад —прошептала она.'],
    ];
    for (const [idioma, text] of cases) {
      const { base } = setup(idioma);
      const llm = scriptedLlm([{ text }]);
      base.llm = llm;
      const turns = createTurns(base);
      await turns.begin(ID, 'Escucho.');
      const gm = base.list.find((entry) => entry.kind === 'gm');
      expect(gm?.text).toBe(text);
      expect(llm.requests[0]!.messages[0]!.content).toContain(bloqueIdioma(idioma));
      const user = llm.requests[0]!.messages.find((entry) => entry.role === 'user')!;
      expect(user.content.endsWith(recordatorioIdioma(idioma))).toBe(true);
    }
  });
});

describe('tareas auxiliares en el idioma de la historia', () => {
  test('prepare en inglés lleva bloque y recordatorio; en español queda igual', async () => {
    const en = setup('en');
    en.game.c.title = '';
    const llm = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_plan',
            arguments: JSON.stringify({
              titulo: 'The Salt Lighthouse',
              gancho: 'Something calls from below.',
              mundo: 'A small port.',
              situacion: 'The tide rises.',
              frentes: ['The lighthouse'],
              secretos: ['The key'],
              pnj: ['Mara'],
              lugares: ['The dock'],
              escena_inicial: 'You wake by the lighthouse.',
              adversarios: ['Bandit'],
              tono: 'Salty intrigue.',
            }),
          },
        ],
      },
    ]);
    en.base.llm = llm;
    const ok = await prepareCampaign({ ...en.base, llm }, en.game.c.id);
    expect(ok.ok).toBe(true);
    expect(llm.requests[0]!.messages[0]!.content).toContain(bloqueIdioma('en'));
    expect(llm.requests[0]!.messages[1]!.content.endsWith(recordatorioIdioma('en'))).toBe(true);

    const es = setup('es');
    const old = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_plan',
            arguments: JSON.stringify({
              titulo: 'El faro de sal',
              gancho: 'Algo llama bajo el agua.',
              mundo: 'Un puerto.',
              situacion: 'La marea sube.',
              frentes: ['El faro'],
              secretos: ['La llave'],
              pnj: ['Mira'],
              lugares: ['El muelle'],
              escena_inicial: 'Despiertas en el muelle.',
              adversarios: ['Bandido'],
              tono: 'Intriga salada.',
            }),
          },
        ],
      },
    ]);
    es.base.llm = old;
    const oldOk = await prepareCampaign({ ...es.base, llm: old }, es.game.c.id);
    expect(oldOk.ok).toBe(true);
    expect(old.requests[0]!.messages[0]!.content).toBe(loadPrompt('plan'));
    expect(old.requests[0]!.messages[0]!.content).not.toContain('# Idioma de la historia');
    expect(old.requests[0]!.messages[1]!.content.endsWith('Entrega el plan con la herramienta entregar_plan.')).toBe(true);
  });

  test('prepare en chino y ruso pide nombres con la escritura local', async () => {
    for (const idioma of ['zh', 'ru'] as const) {
      const { base, game } = setup(idioma);
      const llm = scriptedLlm([
        {
          calls: [
            {
              name: 'entregar_plan',
              arguments: JSON.stringify({
                titulo: 'T',
                gancho: 'G',
                mundo: 'M',
                situacion: 'S',
                frentes: ['F'],
                secretos: ['X'],
                pnj: ['P'],
                lugares: ['L'],
                escena_inicial: 'E',
                tono: 'O',
              }),
            },
          ],
        },
      ]);
      base.llm = llm;
      const ok = await prepareCampaign({ ...base, llm }, game.c.id);
      expect(ok.ok).toBe(true);
      const user = llm.requests[0]!.messages[1]!.content;
      expect(user).toContain(idioma === 'zh' ? 'escritura china' : 'escritura rusa');
      expect(user).not.toContain('elige de esta lista');
    }
  });

  test('suggest lleva bloque y recordatorio', async () => {
    const { base, game } = setup('en');
    const llm = scriptedLlm([
      {
        purpose: 'sugerencias',
        calls: [{ name: 'sugerir', arguments: JSON.stringify({ opciones: ['Open the door', 'Listen'] }) }],
      },
    ]);
    expect(await updateSuggestions({ ...base, llm }, game.c.id)).toBe(true);
    expect(llm.requests[0]!.messages[0]!.content).toContain(bloqueIdioma('en'));
    expect(llm.requests[0]!.messages[1]!.content.endsWith(recordatorioIdioma('en'))).toBe(true);
    expect(game.c.turn.suggestions).toEqual(['Open the door', 'Listen']);
  });

  test('helper acepta deps con idioma y conserva el español exacto', async () => {
    const ix = indexContent(makePartidaPack());
    const pc = makePc('pc1', 'Kael');
    const draft = {
      classId: pc.classId,
      subclassId: pc.subclassId,
      ancestryId: pc.ancestryId,
      communityId: pc.communityId,
      cardIds: pc.cards.map((card) => card.id),
      experiences: ['', ''],
    };
    const fr = scriptedLlm([
      { calls: [{ name: 'entregar_personaje', arguments: JSON.stringify({ nombre: 'Luc' }) }] },
    ]);
    const out = await suggestCharacter(fr, draft, 'nombre', ix, [], undefined, 'fr');
    expect(out.nombre).toBe('Luc');
    expect(fr.requests[0]!.messages[0]!.content).toContain(bloqueIdioma('fr'));
    expect(fr.requests[0]!.messages[1]!.content.endsWith(recordatorioIdioma('fr'))).toBe(true);

    const es = scriptedLlm([
      { calls: [{ name: 'entregar_personaje', arguments: JSON.stringify({ nombre: 'Nia' }) }] },
    ]);
    await suggestCharacter(es, draft, 'nombre', ix, []);
    expect(es.requests[0]!.messages[0]!.content).toBe(loadPrompt('personaje'));
    expect(es.requests[0]!.messages[1]!.content).toContain('Completa solo lo pedido para este personaje.');
    expect(es.requests[0]!.messages[1]!.content).not.toContain('# Idioma de la historia');
  });

  test('memory usa el idioma de la partida en el texto y limpia sin romper chino', async () => {
    const { game, base } = setup('zh');
    game.c.secret.summary = '旧记忆';
    for (let index = 1; index <= 16; index += 1) {
      const seq = (index - 1) * 2 + 1;
      base.list.push(
        message(seq, { kind: 'player', text: `行动 ${index} ${'甲'.repeat(3000)}`, characterId: 'pc1', userId: 'user-pc1' }),
        message(seq + 1, { kind: 'gm', text: `回答 ${index} ${'乙'.repeat(3000)}` }),
      );
    }
    const llm = scriptedLlm([{ text: '新的记忆：门后有人。' }]);
    base.llm = llm;
    expect(await updateMemory(base, game.c.id)).toBe(true);
    expect(game.c.secret.summary).toBe('新的记忆：门后有人。');
    const system = llm.requests[0]!.messages[0]!.content;
    const user = llm.requests[0]!.messages[1]!.content;
    expect(system).toContain(bloqueIdioma('zh'));
    expect(user).toContain('en chino simplificado');
    expect(user).toContain('旧记忆');
    expect(user.endsWith(recordatorioIdioma('zh'))).toBe(true);

    const en = setup('en');
    en.game.c.secret.summary = 'OLD';
    for (let index = 1; index <= 16; index += 1) {
      const seq = (index - 1) * 2 + 1;
      en.base.list.push(
        message(seq, { kind: 'player', text: `Play ${index} ${'a'.repeat(3000)}`, characterId: 'pc1', userId: 'user-pc1' }),
        message(seq + 1, { kind: 'gm', text: `Answer ${index} ${'b'.repeat(3000)}` }),
      );
    }
    const enLlm = scriptedLlm([{ text: 'New memory.' }]);
    en.base.llm = enLlm;
    expect(await updateMemory(en.base, en.game.c.id)).toBe(true);
    const enUser = enLlm.requests[0]!.messages[1]!.content;
    expect(enUser).toContain('en inglés');
    expect(enUser).not.toContain('en español');
    expect(enUser.endsWith(recordatorioIdioma('en'))).toBe(true);
  });
});
