import { describe, expect, test, vi } from 'vitest';
import { createTurns } from '../src/gm/turn.ts';
import { dropEcho, spokenRoll } from '../src/gm/prose.ts';
import { scriptedLlm, LlmError } from '../src/gm/llm.ts';
import type { ChatMessage, ChatOptions, ChatResult, Llm } from '../src/gm/llm.ts';
import type { TurnDeps } from '../src/gm/turn.ts';
import { resolveRoll } from '../src/engine/roll-flow.ts';
import { defend } from '../src/engine/hits.ts';
import { makePartidaPack, makePc } from './motor-partida-fixture.ts';
import { createFakeBase, gameWith } from './dj-base.ts';
import { INITIAL_PLAY } from '../src/gm/prepare.ts';
import type { ContentPack } from '../src/shared/types.ts';

const ID = 'camp1';

function call(name: string, args: unknown, id?: string) {
  return { id, name, arguments: JSON.stringify(args) };
}

function setup(options: { rng?: number[]; pack?: ContentPack; config?: Record<string, unknown> } = {}) {
  const pc = makePc('pc1', 'Kael');
  const game = gameWith([pc], options.rng ?? [9, 4, 8, 3, 7, 2, 6, 1, 5, 10, 11, 12], { pack: options.pack });
  const base = createFakeBase(game, options.config);
  return { pc, game, base };
}

describe('turno del DJ', () => {
  test('spokenRoll quita la tirada pedida con palabras', () => {
    const piden = [
      '**Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos.',
      'Haz una tirada de Agilidad.',
      'Necesito una tirada de instinto.',
      'Kael, tirada de Agilidad (dificultad 13).',
      'Fuerza, dificultad 14.',
      '¿Me haces una tirada de Conocimiento?',
      'Tiren Presencia los dos.',
      'Haz una prueba de fuerza para sostener la viga.',
      'Eso requiere una tirada de Destreza.',
      'Lanza los dados: Agilidad, dificultad 11.',
    ];
    for (const frase of piden) {
      const salida = spokenRoll(frase);
      expect(salida.asked).toBe(true);
      expect(salida.text).not.toContain('*');
    }
    const frase = '**Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos.';
    const quitada = spokenRoll(frase);
    expect(quitada.text).toBe('');
    expect(quitada.phrases).toEqual([
      'Tira Fuerza, dificultad 12; Nima, tira Instinto para leer dónde pisan los huesos.',
    ]);
    expect(quitada.phrases.join(' ')).not.toContain('*');
    expect(spokenRoll('Lanza los dados: Agilidad, dificultad 11.').text).toBe('');
    expect(spokenRoll('Kael: tira Agilidad.').text).toBe('');
    expect(spokenRoll('El suelo cede: tira Agilidad, dificultad 13.').text).toBe('');
    expect(spokenRoll('El suelo cede bajo tus botas: tira Agilidad, dificultad 13.').text).toBe(
      'El suelo cede bajo tus botas.',
    );
    const noPiden = [
      'Superas la dificultad 12 y la puerta cede.',
      'Tu tirada de Fuerza basta para abrirla.',
      'Con esa tirada de Agilidad llegas justo a tiempo.',
      'La tirada de Instinto de Nima revela el rastro.',
      'Tira de la cuerda con fuerza.',
      '—Lanza esa cuerda, ¡rápido!',
      'La lanza se clava a un palmo de tu bota.',
      'Fue una prueba de fuerza entre dos clanes.',
      '—Haz lo que quieras —dice Presencia, la vieja del faro.',
      'El viejo tira la red y mira la dificultad del terreno.',
      'Con mucha dificultad, 3 hombres levantan la viga.',
      'Tira el dado de hueso sobre la mesa y se ríe.',
      '—Necesito una prueba de que no mientes —dice la capitana.',
      '—Quiero una prueba de tu lealtad.',
      'Te toca a ti decidir.',
      'Haz la prueba del agua, si te atreves.',
      'Quiero que sepas que tu Presencia me incomoda.',
      'Conocimiento es poder, dice el letrero.',
    ];
    for (const frase of noPiden) {
      const salida = spokenRoll(frase);
      expect(salida.asked).toBe(false);
      expect(salida.text).toBe(frase);
    }
  });

  test('dropEcho quita solo el párrafo copiado completo', () => {
    const input = '—Abro la puerta despacio y miro dentro con cuidado.';
    expect(dropEcho(`La niebla se aparta.\n\n${input}\n\nEl viento sopla.`, input)).toBe(
      'La niebla se aparta.\n\nEl viento sopla.',
    );
    const corta = 'La niebla.\n\n—Vamos ya.\n\nEl viento.';
    expect(dropEcho(corta, 'Vamos ya.')).toBe(corta);
    const conAcotacion = `La niebla.\n\n—Abro la puerta despacio y miro dentro con cuidado —dice Kael.\n\nEl viento.`;
    expect(dropEcho(conAcotacion, input)).toBe(conAcotacion);
    const distinta = 'La niebla.\n\n—Cierro la ventana despacio y miro afuera con cuidado.\n\nEl viento.';
    expect(dropEcho(distinta, input)).toBe(distinta);
    expect(dropEcho(input, input)).toBe(input);
  });

  test('el eco del jugador no queda en la narración final', async () => {
    const { base } = setup();
    const input = '—Abro la puerta despacio y miro dentro con cuidado.';
    const llm = scriptedLlm([
      { text: `La niebla se aparta.\n\n${input}\n\nEl viento sopla.` },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, input);
    const gm = base.list.find((message) => message.kind === 'gm');
    expect(gm?.text).toBe('La niebla se aparta.\n\nEl viento sopla.');
  });

  test('en vivo la petición letra por letra no publica reset ni trozos', async () => {
    const { base } = setup();
    const texto =
      'La niebla se aparta. **Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos. El viento sopla.';
    const llm: Llm = {
      async chat(_messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
        if (opts.purpose === 'sugerencias' || opts.purpose === 'memoria') {
          return { text: '', calls: [], usage: { prompt: 0, completion: 0 }, finish: 'stop', ms: 0 };
        }
        for (const letra of texto) opts.onText?.(letra);
        return { text: texto, calls: [], usage: { prompt: 0, completion: 0 }, finish: 'stop', ms: 0 };
      },
    };
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Escucho.');
    const deltaEvents = base.events.filter((event) => event.type === 'delta');
    expect(deltaEvents.some((event) => event.reset === true)).toBe(false);
    const gm = base.list.find((message) => message.kind === 'gm');
    expect(gm?.text).toBe('La niebla se aparta. El viento sopla.');
    expect(gm?.text).not.toMatch(/Tira|Fuerza|Instinto|dificultad/);
  });

  test('tirar Agilidad para atacar con atacar espera sin aviso', async () => {
    const { base } = setup();
    base.game.c.scene.kind = 'combat';
    base.game.c.scene.adversaries = [
      {
        id: 'adv1',
        defId: 'bandit',
        name: 'Bandido',
        hp: 5,
        hpMax: 5,
        stress: 2,
        stressMax: 2,
        difficulty: 12,
        range: 'melee',
        engaged: [],
        conditions: [],
        effects: [],
        used: {},
        tokens: {},
        defeated: false,
        known: true,
        fate: null,
        portrait: null,
      },
    ];
    const llm = scriptedLlm([
      {
        text: 'Tira Agilidad para atacar.',
        calls: [call('atacar', { personaje: 'Kael', objetivos: ['Bandido'] }, 'a1')],
      },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Ataco al bandido.');
    expect(base.game.c.turn.status).toBe('waiting');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    expect(llm.requests).toHaveLength(1);
    expect(base.getTurn()?.askRoll).toBeNull();
    expect(
      base.getTurn()?.messages.some((message) => message.content.includes('Escribiste «')),
    ).toBe(false);
  });

  test('pedir_tirada con argumentos malos no apaga el aviso', async () => {
    const { base } = setup();
    const llm = scriptedLlm([
      {
        text: 'Tira Agilidad para atacar.',
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Agilidad', dificultad: 99, motivo: 'Atacar', tipo: 'accion' },
            'mal',
          ),
        ],
      },
      { text: 'La puerta sigue cerrada.' },
      { text: 'Nada cambia.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Intento atacar.');
    expect(llm.requests).toHaveLength(3);
    const avisos = llm.requests[2]!.messages.filter(
      (message) => message.role === 'user' && message.content.includes('Escribiste «Tira Agilidad para atacar.»'),
    );
    expect(avisos).toHaveLength(1);
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('tirada pedida con palabras avisa y el modelo corrige con pedir_tirada', async () => {
    const { base } = setup();
    const frase = '**Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos';
    const llm = scriptedLlm([
      { text: `La escena tiembla. ${frase}` },
      {
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Fuerza', dificultad: 12, motivo: 'Leer los huesos', tipo: 'accion' },
            'r1',
          ),
        ],
      },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro los huesos.');
    expect(base.game.c.turn.status).toBe('waiting');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    expect(llm.requests).toHaveLength(2);
    const aviso = llm.requests[1]!.messages.at(-1)!;
    expect(aviso.role).toBe('user');
    expect(aviso.content).toBe(
      '[Mesa] Escribiste «Tira Fuerza, dificultad 12; Nima, tira Instinto para leer dónde pisan los huesos» y así nadie puede lanzar los dados. Llama a `pedir_tirada` con eso. No repitas lo ya narrado.',
    );
    const saved = base.getTurn();
    expect(saved?.askRoll).toBeNull();
    expect(saved?.rollNudged).toBe(true);
    expect(
      saved?.messages.filter((message) => message.role === 'assistant').some((message) => message.content.includes('Tira Fuerza')),
    ).toBe(false);
    expect(base.list.some((message) => message.kind === 'gm' && message.text.includes('Tira Fuerza'))).toBe(false);
  });

  test('si insiste con palabras el turno cierra con un solo aviso', async () => {
    const { base } = setup();
    const frase = '**Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos';
    const llm = scriptedLlm([
      { text: `La escena tiembla. ${frase}` },
      { text: `El polvo cae. ${frase}` },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro los huesos.');
    expect(llm.requests).toHaveLength(2);
    expect(base.game.c.turn.status).toBe('idle');
    const avisos = llm.requests[1]!.messages.filter(
      (message) => message.role === 'user' && message.content.includes('Escribiste «'),
    );
    expect(avisos).toHaveLength(1);
    expect(base.list.filter((message) => message.kind === 'gm' && message.text.includes('Tira Fuerza'))).toHaveLength(0);
  });

  test('pedir con palabras y llamar a pedir_tirada no avisa', async () => {
    const { base } = setup();
    const frase = '**Tira Fuerza, dificultad 12; Nima, tira Instinto** para leer dónde pisan los huesos';
    const llm = scriptedLlm([
      {
        text: `La escena tiembla. ${frase}`,
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Fuerza', dificultad: 12, motivo: 'Leer los huesos', tipo: 'accion' },
            'r1',
          ),
        ],
      },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro los huesos.');
    expect(base.game.c.turn.status).toBe('waiting');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    expect(llm.requests).toHaveLength(1);
    expect(
      base.getTurn()?.messages.some((message) => message.content.includes('Escribiste «')),
    ).toBe(false);
    expect(base.getTurn()?.askRoll).toBeNull();
  });

  test('un turno guardado sin askRoll ni rollNudged sigue funcionando', async () => {
    const { base } = setup();
    base.saveTurn(ID, {
      messages: [{ role: 'user', content: '[MESA AHORA]\n...\n[JUGADA]\nSigo.' }],
      queue: [],
      waiting: null,
      notes: [],
      rounds: 0,
      nudged: false,
      input: 'Sigo.',
      upTo: 0,
    });
    const llm = scriptedLlm([{ text: 'La puerta sigue abierta.' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.resume(ID);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'La puerta sigue abierta.')).toBe(true);
  });
  test('narración simple', async () => {
    const { base } = setup();
    const llm = scriptedLlm([{ text: 'La puerta cruje.\n[STYLE?]' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro la puerta.');
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.game.c.turn.spotlight).toBe('players');
    const gm = base.list.filter((message) => message.kind === 'gm');
    expect(gm).toHaveLength(1);
    expect(gm[0]!.text).toBe('La puerta cruje.');
    expect(llm.requests).toHaveLength(1);
    const first = llm.requests[0]!.messages;
    expect(first[0]!.role).toBe('system');
    expect(first[0]!.content).toContain('Eres el DJ de una partida de Daggerheart');
    const user = first.find((message) => message.role === 'user')!;
    expect(user.content).toContain('[MESA AHORA]');
    expect(user.content).toContain('[NOTAS]');
    expect(user.content).toContain('[JUGADA]\nMiro la puerta.');
    expect(base.events.some((event) => event.type === 'delta')).toBe(true);
    expect(base.events.some((event) => event.type === 'deltaEnd')).toBe(true);
    expect(turns.isBusy(ID)).toBe(false);
  });

  test('answer sin herramienta esperando añade la guía de la mesa al final y begin no cambia', async () => {
    const { base } = setup();
    const llm = scriptedLlm([{ text: 'La puerta cruje.' }, { text: 'La puerta sigue igual.' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.answer(ID, 'Kael empuja la puerta');
    const firstUser = llm.requests[0]!.messages.find((message) => message.role === 'user')!;
    expect(firstUser.content).toContain(
      'Kael empuja la puerta\nLa mesa ya aplicó todo esto: solo nárralo.',
    );

    await turns.begin(ID, 'Miro otra vez.');
    const secondUser = llm.requests[1]!.messages.find((message) => message.role === 'user')!;
    expect(secondUser.content).toContain('[JUGADA]\nMiro otra vez.');
    expect(secondUser.content).not.toContain('La mesa ya aplicó todo esto: solo nárralo.');
  });

  test('answer con un turno guardado sin espera también añade la guía de la mesa', async () => {
    const { base } = setup();
    base.saveTurn(ID, {
      messages: [{ role: 'user', content: '[MESA AHORA]\n...\n[JUGADA]\nSigo.' }],
      queue: [],
      waiting: null,
      notes: [],
      rounds: 0,
      nudged: false,
      input: 'Sigo.',
      upTo: 0,
    });
    const llm = scriptedLlm([{ text: 'La puerta sigue abierta.' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.answer(ID, 'La mesa ya aplicó algo');
    const user = llm.requests[0]!.messages.find((message) => message.role === 'user')!;
    expect(user.content).toContain(
      'La mesa ya aplicó algo\nLa mesa ya aplicó todo esto: solo nárralo.',
    );
  });

  test('tirada pedida, espera, respuesta y sigue', async () => {
    const { base, pc } = setup();
    const llm = scriptedLlm([
      {
        calls: [
          call('pedir_tirada', {
            personajes: 'Kael',
            rasgo: 'AGILIDAD',
            dificultad: '12',
            motivo: 'Cruzar el puente roto',
            tipo: 'accion',
          }),
        ],
      },
      { text: 'Kael cruza tambaleándose, pero llega al otro lado.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Cruzo el puente.');
    expect(base.game.c.turn.status).toBe('waiting');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    expect(llm.requests).toHaveLength(1);
    expect(base.getTurn()?.waiting).not.toBeNull();

    let guide = '';
    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    await turns.answer(ID, guide);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.game.c.turn.pending).toBeNull();
    expect(llm.requests).toHaveLength(2);
    const second = llm.requests[1]!.messages;
    const tool = second.find((message) => message.role === 'tool');
    expect(tool?.content).toContain('Kael');
    expect(tool?.content).toMatch(/éxito|fallo|crítico/);
    const gm = base.list.filter((message) => message.kind === 'gm');
    expect(gm.at(-1)?.text).toContain('cruza');
    expect(base.game.c.turn.spotlight).toBe('players');
  });

  test('dos golpeados se defienden uno tras otro y el DJ recibe un solo resultado', async () => {
    const pack = structuredClone(makePartidaPack()) as ContentPack;
    const bandit = pack.adversaries.find((entry) => entry.id === 'bandit')!;
    bandit.features.push({
      id: 'doble-golpe',
      name: 'Doble golpe',
      nameEn: 'Double Strike',
      text: 'Golpea a dos personas.',
      form: 'action',
      actions: [
        {
          id: 'doble-golpe-act',
          name: 'Doble golpe',
          nameEn: 'Double Strike',
          kind: 'damage',
          form: 'action',
          costs: [],
          roll: { type: 'attack', trait: 'strength' },
          damage: { formula: '1d6 + 2', types: ['physical'] },
          target: 'hostile',
          targetCount: 2,
        },
      ],
      effects: [],
    });
    const a = makePc('pc1', 'Kael');
    const b = makePc('pc2', 'Nia');
    // Suficientes dados para pegar a ambos y que las armaduras generen esperas de daño.
    const game = gameWith([a, b], [1, 1, 1, 1, 18, 6, 18, 6, 4, 4, 4, 4, 4, 4], { pack });
    game.c.scene.kind = 'combat';
    game.c.scene.adversaries = [
      {
        id: 'adv1',
        defId: 'bandit',
        name: 'Bandido',
        hp: 5,
        hpMax: 5,
        stress: 2,
        stressMax: 2,
        difficulty: 12,
        range: 'melee',
        engaged: [],
        conditions: [],
        effects: [],
        used: {},
        tokens: {},
        defeated: false,
        known: true,
        fate: null,
        portrait: null,
      },
    ];
    game.c.turn.freeMoves = 1;
    game.c.turn.spotlight = 'gm';
    const base = createFakeBase(game);
    const llm = scriptedLlm([
      {
        calls: [
          call('activar_adversario', {
            adversario: 'Bandido',
            accion: 'rasgo',
            rasgo: 'doble golpe',
            objetivos: ['Kael', 'Nia'],
          }),
        ],
      },
      { text: 'El bandido barre con su cuchillo y ambos retroceden.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Atacamos al bandido.');
    expect(base.game.c.turn.pending?.type).toBe('damage');
    expect(base.game.c.turn.queue?.[0]?.type).toBe('damage');
    expect(llm.requests).toHaveLength(1);

    let guide1 = '';
    base.update(ID, (g) => {
      guide1 = defend(g, 'pc1', { armor: 1 }).guide;
    });
    await turns.answer(ID, guide1);
    expect(llm.requests).toHaveLength(1);
    expect(base.game.c.turn.pending?.type).toBe('damage');
    expect(base.getTurn()?.notes.length).toBe(1);

    let guide2 = '';
    base.update(ID, (g) => {
      guide2 = defend(g, 'pc2', { armor: 1 }).guide;
    });
    await turns.answer(ID, guide2);
    expect(llm.requests).toHaveLength(2);
    const second = llm.requests[1]!.messages;
    const tools = second.filter((message) => message.role === 'tool');
    expect(tools).toHaveLength(1);
    expect(tools[0]!.content).toContain('Kael');
    expect(tools[0]!.content).toContain('Nia');
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('varias llamadas en un mensaje con espera a la mitad', async () => {
    const { base, pc } = setup();
    const llm = scriptedLlm([
      {
        calls: [
          call('anotar', { tipo: 'hecho', titulo: 'Antes', texto: 'Nota antes.' }, 'a'),
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Instinto', dificultad: 10, motivo: 'Oír algo', tipo: 'accion' },
            'b',
          ),
          call('anotar', { tipo: 'hecho', titulo: 'Después', texto: 'Nota después.' }, 'c'),
          call('anotar', { tipo: 'lugar', titulo: 'Sitio', texto: 'Un lugar.' }, 'd'),
        ],
      },
      { text: 'Sigues adelante con cuidado.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Escucho y avanzo.');
    const titles1 = base.game.c.journal.map((entry) => entry.title);
    expect(titles1).toContain('Antes');
    expect(titles1).not.toContain('Después');
    expect(titles1).not.toContain('Sitio');
    expect(base.game.c.turn.pending?.type).toBe('roll');

    let guide = '';
    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    await turns.answer(ID, guide);
    const titles2 = base.game.c.journal.map((entry) => entry.title);
    expect(titles2).toEqual(expect.arrayContaining(['Antes', 'Después', 'Sitio']));
    expect(llm.requests).toHaveLength(2);
    const second = llm.requests[1]!.messages;
    const toolMessages = second.filter((message) => message.role === 'tool');
    expect(toolMessages.map((message) => message.toolCallId)).toEqual(['a', 'b', 'c', 'd']);
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('error de regla que el modelo corrige', async () => {
    const { base } = setup();
    const llm = scriptedLlm([
      {
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Fuerza', dificultad: 99, motivo: 'Forzar', tipo: 'accion' },
            'mal',
          ),
        ],
      },
      {
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Fuerza', dificultad: 15, motivo: 'Forzar', tipo: 'accion' },
            'bien',
          ),
        ],
      },
      { text: 'Con un empujón se abre.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Empujo la puerta.');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    expect(llm.requests).toHaveLength(2);
    const errorTool = llm.requests[1]!.messages.find((message) => message.role === 'tool');
    expect(errorTool?.content).toContain('"error"');
    expect(errorTool?.content).toContain('dificultad');
  });

  test('aviso único en combate', async () => {
    const { base } = setup();
    base.game.c.scene.kind = 'combat';
    base.game.c.turn.spotlight = 'gm';
    base.game.c.turn.freeMoves = 1;
    base.game.c.turn.activated = [];
    const llm = scriptedLlm([
      { text: 'El bandido te mira fijamente.' },
      { text: 'La tensión se estira.' },
      { text: 'No debería hacer una tercera llamada.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Espero.');
    expect(llm.requests).toHaveLength(2);
    const nudgeMessage = llm.requests[1]!.messages.at(-1)!;
    expect(nudgeMessage.role).toBe('user');
    expect(nudgeMessage.content).toContain('Con ese resultado el foco es tuyo y nadie actuó.');
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('tope de vueltas', async () => {
    const { base } = setup();
    const steps = Array.from({ length: 8 }, (_, index) => ({
      text: `Vuelta ${index + 1}.`,
      calls: [call('anotar', { tipo: 'hecho', titulo: `V${index + 1}`, texto: 'Algo.' }, `c${index + 1}`)],
    }));
    const llm = scriptedLlm(steps);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Sigo.');
    expect(llm.requests).toHaveLength(8);
    expect(llm.requests[7]!.opts?.tools).toBeUndefined();
    expect(llm.requests[0]!.opts?.tools).toBeDefined();
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.game.c.journal.map((entry) => entry.title)).not.toContain('V8');
  });

  test('sugerir cierra', async () => {
    const { base } = setup();
    const llm = scriptedLlm([
      {
        text: 'La puerta queda entreabierta.',
        calls: [call('sugerir', { opciones: ['Entrar', 'Rodear', 'Llamar'] }, 's')],
      },
      { text: 'No debería llamarse otra vez.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro la puerta.');
    expect(llm.requests).toHaveLength(1);
    expect(base.game.c.turn.suggestions).toEqual(['Entrar', 'Rodear', 'Llamar']);
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('modelo caído dos veces y luego bien', async () => {
    const { base } = setup();
    const error = () => new LlmError('El servicio del modelo no está disponible por ahora.', { retry: true });
    const llm = scriptedLlm([{ error: error() }, { error: error() }, { text: 'Al fin responde.' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Hola.');
    expect(llm.requests).toHaveLength(3);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.game.c.turn.error).toBeNull();
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'Al fin responde.')).toBe(true);
  });

  test('caído siempre, error y resume retoma', async () => {
    const { base } = setup();
    const error = () => new LlmError('El servicio del modelo no está disponible por ahora.', { retry: true });
    const llm = scriptedLlm([
      { error: error() },
      { error: error() },
      { error: error() },
      { text: 'Retomo la escena donde estaba.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Hola.');
    expect(base.game.c.turn.status).toBe('error');
    expect(base.game.c.turn.error).toContain('modelo');
    expect(llm.requests).toHaveLength(3);
    expect(base.getTurn()).not.toBeNull();
    expect(base.list.some((message) => message.kind === 'gm')).toBe(false);

    await turns.resume(ID);
    expect(llm.requests).toHaveLength(4);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.game.c.turn.error).toBeNull();
    expect(base.list.some((message) => message.kind === 'gm' && message.text.includes('Retomo'))).toBe(true);
  });

  test('retry conserva los dados', async () => {
    const { base, pc } = setup();
    const llm = scriptedLlm([
      {
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Agilidad', dificultad: 11, motivo: 'Saltar', tipo: 'accion' },
            'roll1',
          ),
        ],
      },
      { text: 'Primera respuesta del DJ.' },
      { text: 'Respuesta repetida del DJ.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Salto.');
    let guide = '';
    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    await turns.answer(ID, guide);
    const rollMessage = base.list.find((message) => message.kind === 'roll');
    expect(rollMessage).toBeDefined();
    const rollSnapshot = structuredClone(rollMessage);
    expect(llm.requests).toHaveLength(2);

    expect(base.restoreLast('llm')).toBe(true);
    await turns.retry(ID);
    expect(llm.requests).toHaveLength(3);
    const after = base.list.filter((message) => message.kind === 'roll');
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(rollSnapshot);
    const gm = base.list.filter((message) => message.kind === 'gm');
    expect(gm.at(-1)?.text).toBe('Respuesta repetida del DJ.');
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('reintenta 429 hasta cinco veces y luego sigue', async () => {
    const sleeps: number[] = [];
    const { base } = setup({ config: { sleep: async (ms: number) => { sleeps.push(ms); }, delays: { busy: [2000, 4000, 8000, 15000, 25000], fail: [2000, 6000] } } });
    const busy = () => new LlmError('El modelo está ocupado.', { retry: true, busy: true });
    const llm = scriptedLlm([
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { text: 'Por fin responde.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Hola.');
    expect(llm.requests).toHaveLength(6);
    expect(sleeps).toEqual([2000, 4000, 8000, 15000, 25000]);
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('un reintento descarta el texto a medias con reset', async () => {
    const { base } = setup();
    let attempt = 0;
    const llm = {
      async chat(_messages: unknown, opts?: { onText?: (text: string) => void }) {
        attempt += 1;
        if (attempt === 1) {
          opts?.onText?.('Texto a medias');
          throw new LlmError('Se cortó la respuesta.', { retry: true });
        }
        opts?.onText?.('Texto bueno.');
        return { text: 'Texto bueno.', calls: [], usage: { prompt: 0, completion: 0 }, finish: 'stop', ms: 0 };
      },
    };
    base.llm = llm as typeof base.llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Hola.');
    expect(base.events.some((event) => event.type === 'delta' && event.reset === true)).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'Texto bueno.')).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm' && message.text.includes('medias'))).toBe(false);
  });

  test('un turno cortado por tiempo total sigue en high y el siguiente vuelve a max', async () => {
    const { base } = setup({ config: { effort: 'max' } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const llm = scriptedLlm([
        {
          error: new LlmError('El modelo tardó demasiado en terminar.', {
            retry: true,
            slow: true,
          }),
        },
        { text: 'La puerta cede.' },
        { text: 'El pasillo sigue oscuro.' },
      ]);
      base.llm = llm;
      const turns = createTurns(base);
      await turns.begin(ID, 'Empujo la puerta.');
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'high']);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toBe(
        'El modelo se pasó de tiempo en max (turno); sigue en high.',
      );
      expect(
        base.list.some((message) => message.kind === 'gm' && message.text === 'La puerta cede.'),
      ).toBe(true);
      expect(base.game.c.turn.status).toBe('idle');

      await turns.begin(ID, 'Sigo por el pasillo.');
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'high', 'max']);
      expect(
        base.list.some(
          (message) => message.kind === 'gm' && message.text === 'El pasillo sigue oscuro.',
        ),
      ).toBe(true);
      expect(base.game.c.turn.status).toBe('idle');
    } finally {
      warn.mockRestore();
    }
  });

  test('en el turno un 5xx tras tiempo total mantiene high', async () => {
    const { base } = setup({ config: { effort: 'max' } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const llm = scriptedLlm([
        {
          error: new LlmError('El modelo tardó demasiado en terminar.', {
            retry: true,
            slow: true,
          }),
        },
        {
          error: new LlmError('El servicio del modelo no está disponible por ahora.', {
            retry: true,
            status: 503,
          }),
        },
        { text: 'Responde al final.' },
      ]);
      base.llm = llm;
      const turns = createTurns(base);
      await turns.begin(ID, 'Hola.');
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'high', 'high']);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(base.game.c.turn.status).toBe('idle');
      expect(
        base.list.some(
          (message) => message.kind === 'gm' && message.text === 'Responde al final.',
        ),
      ).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  test('en el turno un silencio o un 5xx mantienen max en el reintento', async () => {
    const failures = [
      new LlmError('El modelo tardó demasiado en responder.', { retry: true }),
      new LlmError('El servicio del modelo no está disponible por ahora.', {
        retry: true,
        status: 503,
      }),
    ];
    for (const failure of failures) {
      const { base } = setup({ config: { effort: 'max' } });
      const llm = scriptedLlm([{ error: failure }, { text: 'Responde.' }]);
      base.llm = llm;
      const turns = createTurns(base);
      await turns.begin(ID, 'Hola.');
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'max']);
      expect(base.game.c.turn.status).toBe('idle');
    }
  });

  test('en un turno con narración, tirada y segunda narración ninguna petición repite texto', async () => {
    const { base, pc } = setup();
    base.list.push({
      id: 'h1',
      seq: 1,
      kind: 'player',
      userId: pc.userId,
      characterId: pc.id,
      text: 'Empiezo a investigar.',
      data: null,
      at: 'now',
    });
    const llm = scriptedLlm([
      {
        text: 'Primera narración única.',
        calls: [
          call(
            'pedir_tirada',
            { personajes: ['Kael'], rasgo: 'Instinto', dificultad: 12, motivo: 'Ver el faro', tipo: 'accion' },
            'roll-turno',
          ),
        ],
      },
      { text: 'Segunda narración distinta.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro el faro.', 1);
    let guide = '';
    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    await turns.answer(ID, guide, 1);
    expect(llm.requests).toHaveLength(2);
    for (const request of llm.requests) {
      const serialized = JSON.stringify(request.messages);
      expect(serialized.split('Primera narración única.').length - 1).toBeLessThanOrEqual(1);
      expect(serialized.split('Segunda narración distinta.').length - 1).toBe(0);
      expect(serialized).not.toContain('undefined');
    }
    const second = JSON.stringify(llm.requests[1]!.messages);
    expect(second.split('Primera narración única.').length - 1).toBe(1);
  });

  test('una herramienta que falla tras cambiar algo deja la partida igual', async () => {
    const { base } = setup();
    const before = structuredClone(base.game.pcs.get('pc1'));
    const llm = scriptedLlm([
      {
        calls: [
          call(
            'dar',
            { personaje: 'Kael', objeto: 'Poción', oro: -999 },
            'dar-mal',
          ),
        ],
      },
      { text: 'No pasa nada.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Rebusco en la mochila.', 0);
    expect(structuredClone(base.game.pcs.get('pc1'))).toEqual(before);
    expect(base.game.pcs.get('pc1')!.items).toHaveLength(0);
    expect(base.game.pcs.get('pc1')!.gold).toEqual(before!.gold);
    const tool = llm.requests[1]!.messages.find((message) => message.role === 'tool');
    expect(tool?.content).toContain('"error"');
  });

  test('sugerir al final del mensaje y aviso de combate también al cerrar por sugerir', async () => {
    const { base } = setup();
    base.game.c.scene.kind = 'combat';
    base.game.c.turn.spotlight = 'gm';
    base.game.c.turn.freeMoves = 1;
    base.game.c.turn.activated = [];
    const llm = scriptedLlm([
      {
        calls: [
          call('sugerir', { opciones: ['Entrar', 'Rodear', 'Llamar'] }, 's1'),
          call('anotar', { tipo: 'hecho', titulo: 'Después', texto: 'Sí se anotó.' }, 'a1'),
        ],
      },
      { text: 'La tensión sigue.' },
      { text: 'No debería llamarse.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro alrededor.', 0);
    expect(base.game.c.journal.some((entry) => entry.title === 'Después')).toBe(true);
    expect(base.game.c.turn.suggestions).toEqual(['Entrar', 'Rodear', 'Llamar']);
    expect(llm.requests).toHaveLength(2);
    const last = llm.requests[1]!.messages.at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content).toContain('Con ese resultado el foco es tuyo y nadie actuó.');
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('cancel a mitad de un trozo descarta el texto y una respuesta tardía no escribe nada', async () => {
    const { base } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const llm = {
      async chat(_messages: unknown, opts?: { onText?: (text: string) => void }) {
        opts?.onText?.('Hola mundo');
        await gate;
        return { text: 'Respuesta tardía', calls: [], usage: { prompt: 0, completion: 0 }, finish: 'stop', ms: 0 };
      },
    };
    base.llm = llm as typeof base.llm;
    const turns = createTurns(base);
    const running = turns.begin(ID, 'Hablo.', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(base.events.some((event) => event.type === 'delta' && event.text.includes('Hola'))).toBe(true);
    const canceling = turns.cancel(ID);
    release();
    await canceling;
    await running;
    expect(base.events.some((event) => event.type === 'delta' && event.reset === true)).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm' && message.text.includes('tardía'))).toBe(false);
    expect(base.events.some((event) => event.type === 'delta' && event.text.includes('tardía'))).toBe(false);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.getTurn()).toBeNull();
    expect(turns.isBusy(ID)).toBe(false);
  });

  test('cancel entre dos herramientas no ejecuta la segunda', async () => {
    const { base } = setup();
    let turns: ReturnType<typeof createTurns>;
    let canceled = false;
    const originalUpdate = base.update;
    base.update = (id, fn) => {
      const value = originalUpdate(id, fn);
      if (!canceled && base.game.c.journal.some((entry) => entry.title === 'Primera')) {
        canceled = true;
        void turns.cancel(ID);
      }
      return value;
    };
    const llm = scriptedLlm([
      {
        calls: [
          call('anotar', { tipo: 'hecho', titulo: 'Primera', texto: 'Uno.' }, 'p1'),
          call('anotar', { tipo: 'hecho', titulo: 'Segunda', texto: 'Dos.' }, 'p2'),
        ],
      },
      { text: 'No debería llegar.' },
    ]);
    base.llm = llm;
    turns = createTurns(base);
    await turns.begin(ID, 'Actúo.', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const titles = base.game.c.journal.map((entry) => entry.title);
    expect(titles).toContain('Primera');
    expect(titles).not.toContain('Segunda');
    expect(llm.requests).toHaveLength(1);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.getTurn()).toBeNull();
  });

  test('ninguna petición contiene tipos en inglés, undefined ni ids internos', async () => {
    const { base } = setup();
    base.game.c.scene.kind = 'exploration';
    const llm = scriptedLlm([{ text: 'La puerta cruje.' }]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Miro la puerta.', 0);
    const serialized = JSON.stringify(llm.requests.map((request) => request.messages));
    expect(serialized).not.toMatch(/exploration|physical|undefined|\bpc1\b|\bcamp1\b|\balive\b|\bdown\b|\bshortRest\b|\beach\b|\bbruiser\b/);
  });

  test('el plan secreto y las notas secretas van al modelo pero nunca a publish', async () => {
    const { base } = setup();
    base.game.c.secret.plan = 'PLAN_SECRETO_FARO_123';
    base.game.c.journal.push({
      id: 'j1',
      kind: 'npc',
      title: 'El farero',
      text: 'NOTA_SECRETA_LLAVE_456',
      state: '',
      knownBy: 'Solo el farero',
      secret: true,
      portrait: null,
      updatedAt: 'ayer',
    });
    const llm = scriptedLlm([
      {
        calls: [
          call(
            'anotar',
            {
              tipo: 'hecho',
              titulo: 'Algo oculto',
              texto: 'OTRA_NOTA_SECRETA_789',
              secreto: true,
              saben: 'Nadie',
            },
            'n1',
          ),
        ],
      },
      { text: 'El viento trae olor a sal.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Huelo el aire.');
    const allPrompt = JSON.stringify(llm.requests.map((request) => request.messages));
    expect(allPrompt).toContain('PLAN_SECRETO_FARO_123');
    expect(allPrompt).toContain('NOTA_SECRETA_LLAVE_456');
    expect(allPrompt).toContain('OTRA_NOTA_SECRETA_789');
    const published = JSON.stringify(base.events) + JSON.stringify(base.list);
    expect(published).not.toContain('PLAN_SECRETO_FARO_123');
    expect(published).not.toContain('NOTA_SECRETA_LLAVE_456');
    expect(published).not.toContain('OTRA_NOTA_SECRETA_789');
  });

  test('un turno nuevo mientras las sugerencias siguen pendientes aborta la señal y no guarda las viejas', async () => {
    const { base } = setup({ config: { effort: 'high' } });
    const suggestionSignals: AbortSignal[] = [];
    let suggestionCalls = 0;
    let narrationCalls = 0;
    let releaseOld!: () => void;
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const llm: Llm = {
      async chat(_messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
        if (opts.purpose === 'sugerencias') {
          suggestionCalls += 1;
          if (opts.signal) suggestionSignals.push(opts.signal);
          if (suggestionCalls === 1) {
            await oldGate;
            return {
              text: '',
              calls: [{ id: 's-old', name: 'sugerir', arguments: JSON.stringify({ opciones: ['Vieja'] }) }],
              usage: { prompt: 0, completion: 0 },
              finish: 'tool_calls',
              ms: 0,
            };
          }
          return {
            text: '',
            calls: [{ id: 's-new', name: 'sugerir', arguments: JSON.stringify({ opciones: ['Nueva'] }) }],
            usage: { prompt: 0, completion: 0 },
            finish: 'tool_calls',
            ms: 0,
          };
        }
        narrationCalls += 1;
        return {
          text: narrationCalls === 1 ? 'Narración uno.' : 'Narración dos.',
          calls: [],
          usage: { prompt: 0, completion: 0 },
          finish: 'stop',
          ms: 0,
        };
      },
    };
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Primer turno.', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(suggestionSignals).toHaveLength(1);
    expect(suggestionSignals[0]!.aborted).toBe(false);

    await turns.begin(ID, 'Segundo turno.', 0);
    expect(suggestionSignals[0]!.aborted).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'Narración dos.')).toBe(true);
    expect(base.game.c.turn.suggestions).not.toContain('Vieja');

    releaseOld();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'Narración uno.')).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm' && message.text === 'Narración dos.')).toBe(true);
    expect(base.game.c.turn.suggestions).toEqual(['Nueva']);
  });

  test('las sugerencias de una campaña no abortan las de otra', async () => {
    const first = setup({ config: { effort: 'high' } });
    const second = setup();
    first.game.c.scene.place = 'Campaña Alfa';
    second.game.c.scene.place = 'Campaña Beta';
    const bases = new Map([
      ['A', first.base],
      ['B', second.base],
    ]);
    const baseOf = (id: string) => {
      const found = bases.get(id);
      if (!found) throw new Error(`Campaña desconocida: ${id}`);
      return found;
    };
    const signalsA: AbortSignal[] = [];
    const signalsB: AbortSignal[] = [];
    let releaseA!: () => void;
    let releaseB!: () => void;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const gateB = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    const llm: Llm = {
      async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
        if (opts.purpose !== 'sugerencias') {
          return {
            text: 'Narración breve.',
            calls: [],
            usage: { prompt: 0, completion: 0 },
            finish: 'stop',
            ms: 0,
          };
        }
        const text = messages.map((message) => message.content).join('\n');
        const key = text.includes('Campaña Alfa') ? 'A' : 'B';
        const signals = key === 'A' ? signalsA : signalsB;
        if (opts.signal) signals.push(opts.signal);
        if (signals.length === 1) {
          await (key === 'A' ? gateA : gateB);
          return {
            text: '',
            calls: [
              {
                id: `s-${key}-old`,
                name: 'sugerir',
                arguments: JSON.stringify({ opciones: [`Vieja ${key}`] }),
              },
            ],
            usage: { prompt: 0, completion: 0 },
            finish: 'tool_calls',
            ms: 0,
          };
        }
        return {
          text: '',
          calls: [
            {
              id: `s-${key}-new`,
              name: 'sugerir',
              arguments: JSON.stringify({ opciones: [`Nueva ${key}`] }),
            },
          ],
          usage: { prompt: 0, completion: 0 },
          finish: 'tool_calls',
          ms: 0,
        };
      },
    };
    const deps: TurnDeps = {
      ...first.base,
      llm,
      update: (id, fn) => baseOf(id).update(id, fn),
      load: (id) => baseOf(id).load(id),
      messages: (id) => baseOf(id).messages(id),
      saveTurn: (id, doc) => baseOf(id).saveTurn(id, doc),
      readTurn: (id) => baseOf(id).readTurn(id),
      publish: (id, event) => baseOf(id).publish(id, event),
      snapshot: (id, kind) => baseOf(id).snapshot(id, kind),
      config: { ...(first.base.config ?? {}), effort: 'high' },
    };
    const turns = createTurns(deps);
    await turns.begin('A', 'Primero A.', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await turns.begin('B', 'Primero B.', 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(signalsA).toHaveLength(1);
    expect(signalsB).toHaveLength(1);
    expect(signalsA[0]!.aborted).toBe(false);
    expect(signalsB[0]!.aborted).toBe(false);

    await turns.begin('A', 'Segundo A.', 0);
    expect(signalsA[0]!.aborted).toBe(true);
    expect(signalsB[0]!.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseA();
    releaseB();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(first.game.c.turn.suggestions).toEqual(['Nueva A']);
    expect(second.game.c.turn.suggestions).toEqual(['Vieja B']);
  });
  test('una tirada de acción y otra de reacción por personaje, también tras reiniciar', async () => {
    const { base, pc } = setup();
    const llm = scriptedLlm([
      {
        calls: [
          call('pedir_tirada', {
            personajes: ['Kael'],
            rasgo: 'Agilidad',
            dificultad: 12,
            motivo: 'Saltar el muro',
            tipo: 'accion',
          }, 'a1'),
        ],
      },
      {
        calls: [
          call('pedir_tirada', {
            personajes: ['Kael'],
            rasgo: 'Agilidad',
            dificultad: 12,
            motivo: 'Saltar otra vez',
            tipo: 'accion',
          }, 'a2'),
        ],
      },
      {
        calls: [
          call('pedir_tirada', {
            personajes: ['Kael'],
            rasgo: 'Instinto',
            dificultad: 12,
            motivo: 'Resistir el golpe',
            tipo: 'reaccion',
          }, 'r1'),
        ],
      },
      {
        calls: [
          call('pedir_tirada', {
            personajes: ['Kael'],
            rasgo: 'Instinto',
            dificultad: 12,
            motivo: 'Resistir otra vez',
            tipo: 'reaccion',
          }, 'r2'),
        ],
      },
      { text: 'Kael salta y aguanta el golpe.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    await turns.begin(ID, 'Salto el muro.');
    expect(base.game.c.chapter.plays).toBe(1);
    expect(base.getTurn()?.rolled).toEqual([{ characterId: pc.id, kind: 'action' }]);
    expect(llm.requests).toHaveLength(1);

    let guide = '';
    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    const restarted = createTurns(base);
    await restarted.answer(ID, guide);
    expect(base.game.c.chapter.plays).toBe(1);
    expect(llm.requests).toHaveLength(3);
    const rejectedAction = llm.requests[2]!.messages
      .filter((message) => message.role === 'tool')
      .at(-1)!;
    expect(rejectedAction.content).toContain(
      'Kael ya tiró en esta jugada. Narra lo que provocó y devuelve la palabra a la mesa: ' +
        'la siguiente tirada sale de lo que digan ellos. ' +
        'Si tiene que resistir algo ahora mismo, usa tipo reaccion.',
    );
    expect(base.game.c.turn.status).toBe('waiting');
    expect(base.game.c.turn.pending?.type).toBe('roll');
    if (base.game.c.turn.pending?.type === 'roll') {
      expect(base.game.c.turn.pending.kind).toBe('reaction');
    }
    expect(base.getTurn()?.rolled).toEqual([
      { characterId: pc.id, kind: 'action' },
      { characterId: pc.id, kind: 'reaction' },
    ]);

    base.update(ID, (g) => {
      guide = resolveRoll(g, pc.id, {}).guide;
    });
    await restarted.answer(ID, guide);
    expect(llm.requests).toHaveLength(5);
    const rejectedReaction = llm.requests[4]!.messages
      .filter((message) => message.role === 'tool')
      .at(-1)!;
    expect(rejectedReaction.content).toContain('Kael ya tiró en esta jugada.');
    expect(rejectedReaction.content).not.toContain('usa tipo reaccion');
    expect(base.game.c.chapter.plays).toBe(1);
    expect(base.game.c.turn.status).toBe('idle');
  });

  test('las jugadas suben al empezar, no en apertura, reintento ni respuesta, y deshacer', async () => {
    const { base } = setup();
    base.game.c.chapter = { number: 1, title: 'Uno', plays: 0 };
    base.llm = scriptedLlm([
      { text: 'Apertura.' },
      { error: new LlmError('Se cortó la respuesta.', { retry: false }) },
      { text: 'Respuesta tras reintento.' },
    ]);
    const turns = createTurns(base);
    await turns.begin(ID, INITIAL_PLAY);
    expect(base.game.c.chapter.plays).toBe(0);
    base.snapshot(ID, 'input');
    await turns.begin(ID, 'Miro el faro.');
    expect(base.game.c.chapter.plays).toBe(1);
    expect(base.game.c.turn.status).toBe('error');

    await turns.retry(ID);
    expect(base.game.c.chapter.plays).toBe(1);
    expect(base.game.c.turn.status).toBe('idle');
    expect(base.restoreLast('input')).toBe(true);
    expect(base.game.c.chapter.plays).toBe(0);
  });

});
