import { describe, expect, test } from 'vitest';
import type { Message } from '../src/shared/types.ts';
import { makePc } from './motor-partida-fixture.ts';
import { createFakeBase, gameWith } from './dj-base.ts';
import {
  estimate,
  fit,
  historyMessages,
  systemPrompt,
  turnMessage,
} from '../src/gm/context.ts';
import { memoryCut, memoryGroups, updateMemory, MEMORY_KEEP } from '../src/gm/memory.ts';
import { scriptedLlm } from '../src/gm/llm.ts';
import { pickNames, NAMES } from '../src/gm/names.ts';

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

function setup() {
  const pc = makePc('pc1', 'Kael');
  const game = gameWith([pc], [8, 5, 2, 2, 2, 2, 2, 2]);
  game.c.title = 'El faro hundido';
  game.c.secret.plan = 'PLAN_SECRETO';
  game.c.secret.summary = 'MEMORIA_VIEJA';
  game.c.journal.push({
    id: 'j1',
    kind: 'npc',
    title: 'Mira',
    text: 'Guarda la llave.',
    state: 'confía',
    knownBy: 'Kael',
    secret: true,
    portrait: null,
    updatedAt: '2024-01-01',
  });
  const base = createFakeBase(game);
  return { pc, game, base };
}

describe('contexto', () => {
  test('systemPrompt incluye campaña, personajes, plan, opciones y memoria', () => {
    const { game } = setup();
    const text = systemPrompt(game);
    expect(text).toContain('Eres el DJ de una partida de Daggerheart');
    expect(text).toContain('El faro hundido');
    expect(text).toContain('PLAN_SECRETO');
    expect(text).toContain('Kael');
    expect(text).toContain('Bandido (estándar)');
    expect(text).toContain('Bosque (exploración)');
    expect(text).toContain('MEMORIA_VIEJA');
    expect(text).toContain('# Esta campaña');
    expect(text).toContain('# Los personajes');
    expect(text).toContain('# Para elegir');
    expect(text).toContain('# Lo que ha pasado');
  });

  test('historyMessages formatea y une mensajes seguidos', () => {
    const { game, pc } = setup();
    game.c.secret.summaryUpTo = 2;
    game.c.members[0]!.characterId = pc.id;
    const messages: Message[] = [
      message(1, { kind: 'player', text: 'viejo' }),
      message(2, { kind: 'gm', text: 'vieja respuesta' }),
      message(3, { kind: 'player', text: 'Miro', characterId: pc.id, userId: pc.userId }),
      message(4, { kind: 'aside', text: '¿Tú viste eso?', characterId: pc.id, userId: pc.userId }),
      message(5, {
        kind: 'roll',
        text: 'Kael: éxito',
        characterId: pc.id,
        data: {
          type: 'duality',
          characterId: pc.id,
          kind: 'action',
          trait: 'agility',
          why: 'Saltar',
          hope: 10,
          fear: 4,
          hopeDie: 12,
          fearDie: 12,
          extra: null,
          parts: [],
          total: 17,
          difficulty: 14,
          outcome: 'successHope',
          targets: [],
          damage: null,
          lines: [],
        },
      }),
      message(6, { kind: 'event', text: 'Kael marca 2 PV.' }),
      message(7, { kind: 'scene', text: 'El faro', data: { type: 'scene', title: 'El faro', place: 'Rocas', image: null } }),
      message(8, { kind: 'gm', text: 'El faro se alza sobre el mar.' }),
    ];
    const out = historyMessages(messages, game);
    expect(out[0]!.role).toBe('user');
    expect(out[0]!.content).toContain('Kael: Miro');
    expect(out[0]!.content).not.toContain('¿Tú viste eso?');
    expect(out[0]!.content).not.toContain('Entre jugadores');
    expect(out[0]!.content).toContain('[Tirada] Kael, Agilidad: 17 contra 14, éxito con Esperanza.');
    expect(out[0]!.content).toContain('[Mesa] Kael marca 2 PV.');
    expect(out[0]!.content).toContain('[Escena] El faro — Rocas');
    expect(out[0]!.content).not.toContain('viejo');
    expect(out[1]).toEqual({ role: 'assistant', content: 'El faro se alza sobre el mar.' });
  });

  test('turnMessage trae mesa, notas priorizadas y jugada', () => {
    const { game, pc } = setup();
    game.c.scene.adversaries.push({
      id: 'adv1',
      defId: 'bandit',
      name: 'Bandido',
      hp: 5,
      hpMax: 7,
      stress: 0,
      stressMax: 3,
      difficulty: 12,
      range: 'melee',
      engaged: [pc.id],
      conditions: [],
      effects: [],
      used: {},
      tokens: {},
      defeated: false,
      known: false,
      fate: null,
      portrait: null,
    });
    const out = turnMessage(game, 'Hablo con Mira.', 'Mira me mira desde lejos').content;
    expect(out).toContain('[MESA AHORA]');
    expect(out).toContain('Capítulo 1');
    expect(out).toContain('Kael: le quedan');
    expect(out).toContain('PV');
    expect(out).toContain('Evasión');
    expect(out).toContain('umbrales');
    expect(out).toContain('adv1');
    expect(out).toContain('le quedan 5 de 7 PV y 0 de 3 de Estrés');
    expect(out).toContain('Dificultad 12');
    expect(out).toContain('pelea con Kael');
    expect(out).toContain('Ficha de Bandido');
    expect(out).toContain('[NOTAS]');
    expect(out).toContain('Mira');
    expect(out).toContain('[secreta]');
    expect(out).toContain('[JUGADA]\nHablo con Mira.');
    expect(out).toMatch(/Nombres libres para PNJ nuevos: [^\n]+, [^\n]+, [^\n]+, [^\n]+\./);
  });

  test('fit recorta la historia más vieja al presupuesto y conserva system y cola', () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: 'user' as const,
      content: `Historia ${index + 1} ${'x'.repeat(3500)}`,
    }));
    const tail = [{ role: 'user' as const, content: 'Jugada actual' }];
    const system = 'Sistema';
    const budget = 2500;
    const fitted = fit({ system, history, turn: tail, budget });
    expect(fitted[0]).toEqual({ role: 'system', content: system });
    expect(fitted.at(-1)).toEqual(tail[0]);
    expect(fitted.some((entry) => entry.content.startsWith('Historia 1 '))).toBe(false);
    expect(fitted.some((entry) => entry.content.startsWith('Historia 8 '))).toBe(true);
    const total = fitted.reduce((sum, entry) => sum + estimate(entry.content), 0);
    expect(total).toBeLessThanOrEqual(budget);
    expect(estimate('abc')).toBe(1);
  });
});

describe('memoria', () => {
  test('resume lo más viejo sin cortar turnos y deja el resto entero', async () => {
    const { game, base } = setup();
    game.c.secret.summary = 'MEMORIA_ANTERIOR';
    for (let index = 1; index <= 16; index += 1) {
      const seq = (index - 1) * 2 + 1;
      base.list.push(
        message(seq, { kind: 'player', text: `Jugada ${index} ${'a'.repeat(3000)}`, characterId: 'pc1', userId: 'user-pc1' }),
        message(seq + 1, { kind: 'gm', text: `Respuesta ${index} ${'b'.repeat(3000)}` }),
      );
    }
    const groups = memoryGroups(base.list, game);
    expect(groups).toHaveLength(16);
    expect(groups.every((group) => group.messages.length === 2)).toBe(true);
    const cut = memoryCut(base.list, game);
    expect(cut.remaining).toBeLessThanOrEqual(MEMORY_KEEP);
    expect(cut.groups.length).toBeGreaterThan(0);
    expect(cut.groups.length).toBeLessThan(16);
    const cutLast = cut.groups.at(-1)!;
    expect(cutLast.messages.at(-1)!.kind).toBe('gm');
    const cutSeqs = new Set(cut.groups.flatMap((group) => group.messages.map((entry) => entry.seq)));
    const next = base.list.find((entry) => !cutSeqs.has(entry.seq))!;
    expect(next.kind).toBe('player');

    const llm = scriptedLlm([{ text: 'Resumen nuevo y preciso.' }]);
    base.llm = llm;
    const ok = await updateMemory(base, game.c.id);
    expect(ok).toBe(true);
    expect(base.game.c.secret.summary).toBe('Resumen nuevo y preciso.');
    expect(base.game.c.secret.summaryUpTo).toBe(cut.cutSeq);
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.messages[0]!.content).toContain('Llevas la memoria');
    const user = llm.requests[0]!.messages[1]!.content;
    expect(user).toContain('MEMORIA_ANTERIOR');
    expect(user).toContain('Jugada 1');
    expect(user).not.toContain('Jugada 16');
  });

  test('si falla no cambia la memoria y se puede reintentar', async () => {
    const { game, base } = setup();
    for (let index = 1; index <= 16; index += 1) {
      const seq = (index - 1) * 2 + 1;
      base.list.push(
        message(seq, { kind: 'player', text: `Jugada ${index} ${'a'.repeat(3000)}`, characterId: 'pc1', userId: 'user-pc1' }),
        message(seq + 1, { kind: 'gm', text: `Respuesta ${index} ${'b'.repeat(3000)}` }),
      );
    }
    base.llm = scriptedLlm([{ error: new Error('caído') }]);
    const failed = await updateMemory(base, game.c.id);
    expect(failed).toBe(false);
    expect(base.game.c.secret.summary).toBe('MEMORIA_VIEJA');
    expect(base.game.c.secret.summaryUpTo).toBe(0);
    base.llm = scriptedLlm([{ text: 'Ahora sí.' }]);
    expect(await updateMemory(base, game.c.id)).toBe(true);
    expect(base.game.c.secret.summary).toBe('Ahora sí.');
  });
});

describe('nombres', () => {
  test('hay unos 240 nombres y pickNames no repite los usados', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(200);
    expect(new Set(NAMES.map((name) => name.toLowerCase())).size).toBe(NAMES.length);
    const rng = { die: (sides: number) => (sides > 1 ? sides : 1) };
    const picked = pickNames(rng, 5, ['alba']);
    expect(picked).toHaveLength(5);
    expect(new Set(picked).size).toBe(5);
    expect(picked.map((name) => name.toLowerCase())).not.toContain('alba');
    expect(pickNames(rng, 300, []).length).toBe(NAMES.length);
  });
});

describe('frases unidas y memoria con reintentos (07c)', () => {
  test('las lines de tiradas y sucesos usan joinSentences', () => {
    const { game, pc } = setup();
    const messages: Message[] = [
      {
        id: 'r',
        seq: 1,
        kind: 'roll',
        userId: null,
        characterId: pc.id,
        text: '',
        at: 'now',
        data: {
          type: 'duality',
          characterId: pc.id,
          kind: 'action',
          trait: 'agility',
          why: 'Saltar',
          hope: 10,
          fear: 4,
          hopeDie: 12,
          fearDie: 12,
          extra: null,
          parts: [],
          total: 17,
          difficulty: 14,
          outcome: 'successHope',
          targets: [],
          damage: null,
          lines: ['Kael gana 1 Esperanza', 'El DJ gana 1 Miedo'],
        },
      },
      {
        id: 'e',
        seq: 2,
        kind: 'event',
        userId: null,
        characterId: null,
        text: '',
        at: 'now',
        data: { type: 'event', icon: 'hp', lines: ['Kael marca 2 PV', 'Kael queda Vulnerable'] },
      },
    ];
    const out = historyMessages(messages, game);
    const content = out[0]!.content;
    expect(content).toContain('[Tirada] Kael, Agilidad: 17 contra 14, éxito con Esperanza. Kael gana 1 Esperanza. El DJ gana 1 Miedo.');
    expect(content).toContain('[Mesa] Kael marca 2 PV. Kael queda Vulnerable.');
  });

  test('la memoria reintenta un 429 y sigue', async () => {
    const { game, base } = setup();
    for (let index = 1; index <= 16; index += 1) {
      const seq = (index - 1) * 2 + 1;
      base.list.push(
        message(seq, { kind: 'player', text: `Jugada ${index} ${'a'.repeat(3000)}`, characterId: 'pc1', userId: 'user-pc1' }),
        message(seq + 1, { kind: 'gm', text: `Respuesta ${index} ${'b'.repeat(3000)}` }),
      );
    }
    const busy = new (await import('../src/gm/llm.ts')).LlmError('ocupado', { retry: true, busy: true });
    const llm = scriptedLlm([{ error: busy }, { text: 'Resumen tras reintento.' }]);
    base.llm = llm;
    expect(await updateMemory({ ...base, sleep: async () => {} }, game.c.id)).toBe(true);
    expect(llm.requests).toHaveLength(2);
    expect(base.game.c.secret.summary).toBe('Resumen tras reintento.');
  });
});

describe('capítulo y misiones en mesa ahora', () => {
  test('dice las jugadas del capítulo, avisa desde 12 y lista misiones abiertas', () => {
    const { game } = setup();
    game.c.chapter = { number: 1, title: 'Uno', plays: 11 };
    let out = turnMessage(game, 'Miro alrededor.', '').content;
    expect(out).toContain('Jugadas: 11');
    expect(out).not.toContain('ya es largo:');
    expect(out).toContain(
      'Misiones abiertas: ninguna. Si el grupo ya se propuso algo, anótala con sus metas.',
    );

    game.c.chapter.plays = 12;
    game.c.journal.push(
      {
        id: 'q1',
        kind: 'quest',
        title: 'Encender el faro',
        text: 'Falta preparar la lámpara.',
        state: 'open',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: 'ayer',
        goals: [
          { id: 'g1', text: 'Conseguir aceite', done: true },
          { id: 'g2', text: 'Subir al faro', done: false },
          { id: 'g3', text: 'Encender la luz', done: false },
        ],
      },
      {
        id: 'q2',
        kind: 'quest',
        title: 'Buscar a Itzel',
        text: 'Desapareció río abajo.',
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: 'ayer',
      },
      {
        id: 'q3',
        kind: 'quest',
        title: 'Misión cumplida',
        text: 'Ya pasó.',
        state: 'done',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: 'ayer',
      },
      {
        id: 'q4',
        kind: 'quest',
        title: 'Misión fallida',
        text: 'Se perdió.',
        state: 'failed',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: 'ayer',
      },
      {
        id: 'q5',
        kind: 'quest',
        title: 'Plan oculto',
        text: 'Solo el DJ lo sabe.',
        state: 'open',
        knownBy: '',
        secret: true,
        portrait: null,
        updatedAt: 'ayer',
        goals: [
          { id: 'g4', text: 'Abrir la caja', done: true },
          { id: 'g5', text: 'Leer la carta', done: false },
        ],
      },
    );
    out = turnMessage(game, 'Miro alrededor.', '').content;
    expect(out).toContain('ya es largo: ciérralo con cerrar_capitulo en cuanto se resuelva algo');
    const line = out.split('\n').find((entry) => entry.startsWith('Misiones abiertas:'))!;
    expect(line).toBe(
      'Misiones abiertas: Encender el faro (1 de 3 metas), Buscar a Itzel, ' +
        '[secreta] Plan oculto (1 de 2 metas).',
    );
    expect(line).not.toContain('Misión cumplida');
    expect(line).not.toContain('Misión fallida');
  });
});

