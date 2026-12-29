import { describe, expect, test } from 'vitest';
import { runTool, toolDefs } from '../src/gm/tools.ts';
import { scriptedLlm, LlmError } from '../src/gm/llm.ts';
import { indexContent } from '../src/engine/content.ts';
import { makePartidaPack, makePc } from './motor-partida-fixture.ts';
import { createFakeBase, gameWith } from './dj-base.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import { suggestCharacter, CHARACTER_LIMITS } from '../src/gm/helper.ts';
import { prepareCampaign, INITIAL_PLAY } from '../src/gm/prepare.ts';
import { createTurns } from '../src/gm/turn.ts';
import { updateSuggestions } from '../src/gm/suggest.ts';
import { readConfig } from '../src/server/config.ts';

function setup() {
  const pc = makePc('pc1', 'Kael');
  const game = gameWith([pc], [12, 8, 5, 4, 3, 2, 1]);
  const base = createFakeBase(game);
  return { pc, game, base };
}

function liveBandit(game: ReturnType<typeof setup>['game']) {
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
      known: false,
      fate: null,
      portrait: null,
    },
  ];
}

describe('herramientas del DJ', () => {
  test('condiciones con nombre corto, paréntesis final y texto largo', () => {
    const { game, base } = setup();
    const larga = 'La teja te pega de lleno y los chicos quedan a merced del polvo…';
    const mala = runTool(game, {
      id: 'cond-larga',
      name: 'condicion',
      arguments: JSON.stringify({ objetivo: 'Kael', condicion: larga, poner: true }),
    });
    expect(mala.failed).toBe(true);
    expect(JSON.parse(mala.result).error).toBe(
      'La condición lleva un nombre corto, como Vulnerable o Envenenado; lo demás va en la narración.',
    );
    expect(game.pcs.get('pc1')!.conditions).toHaveLength(0);

    const paren = runTool(game, {
      id: 'cond-paren',
      name: 'condicion',
      arguments: JSON.stringify({
        objetivo: 'Kael',
        condicion: 'Apresado (1 ficha de zarza en el tobillo)',
        poner: true,
      }),
    });
    expect(paren.failed).toBeUndefined();
    const apresado = game.pcs.get('pc1')!.conditions.find((entry) => entry.id === 'restrained');
    expect(apresado?.name).toBe('Apresado');
    expect(apresado?.until).toBe('1 ficha de zarza en el tobillo');

    const tirada = runTool(game, {
      id: 'roll-larga',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael',
        rasgo: 'Instinto',
        dificultad: 12,
        motivo: 'Leer los huesos',
        tipo: 'accion',
        condicion: larga,
      }),
    });
    expect(tirada.waits).toBe(true);
    const pending = game.c.turn.pending;
    expect(pending?.type).toBe('roll');
    if (pending?.type === 'roll') {
      expect(pending.threat?.conditions ?? []).toHaveLength(0);
      expect(pending.stakes?.failure).toContain(larga);
    }
    base.update('camp1', (g) => {
      g.c.turn.pending = null;
      g.c.turn.queue = [];
    });

    const tools = toolDefs(game);
    const descripcion = 'Cómo queda quien lo sufre: Vulnerable, Apresado, Oculto u otro adjetivo de una o dos palabras, como Cegado o Envenenada. La causa va en tu narración.';
    const pedir = tools.find((tool) => tool.name === 'pedir_tirada')!;
    const condicion = tools.find((tool) => tool.name === 'condicion')!;
    const pedirProps = (pedir.parameters as { properties: Record<string, { description: string }> }).properties;
    const condProps = (condicion.parameters as { properties: Record<string, { description: string }> }).properties;
    expect(pedirProps.condicion!.description).toBe(descripcion);
    expect(condProps.condicion!.description).toBe(descripcion);
  });
  test('toolDefs quita las de combate fuera de combate y enumera la mesa', () => {
    const { game } = setup();
    const outside = toolDefs(game).map((tool) => tool.name);
    expect(outside).toContain('pedir_tirada');
    expect(outside).not.toContain('sugerir');
    for (const name of ['activar_adversario', 'ataque_en_grupo', 'mover', 'terminar_combate']) {
      expect(outside).not.toContain(name);
    }
    liveBandit(game);
    const tools = toolDefs(game);
    const names = tools.map((tool) => tool.name);
    for (const name of ['activar_adversario', 'ataque_en_grupo', 'mover', 'terminar_combate']) {
      expect(names).toContain(name);
    }
    const tirada = tools.find((tool) => tool.name === 'pedir_tirada')!;
    const props = (tirada.parameters as { properties: Record<string, Record<string, unknown>> }).properties;
    expect(JSON.stringify(props.personajes)).not.toContain('Kael');
    expect(JSON.stringify(props.personajes)).not.toContain('enum');
    const activar = tools.find((tool) => tool.name === 'activar_adversario')!;
    expect(JSON.stringify(activar.parameters)).not.toContain('Bandido');
    expect(JSON.stringify(activar.parameters)).not.toContain('adv1');
  });

  test('quitar una condición larga ya guardada funciona', () => {
    const { game } = setup();
    const larga = 'La teja te pega de lleno y los chicos quedan a merced del polvo…';
    game.pcs.get('pc1')!.conditions.push({
      id: 'la_teja_te_pega_de_lleno_y_los_chicos_quedan_a_merced_del_polvo…',
      name: larga,
      until: 'Hasta que se quite',
      from: 'Motor',
      scene: false,
    });
    const quitada = runTool(game, {
      id: 'cond-quitar-larga',
      name: 'condicion',
      arguments: JSON.stringify({ objetivo: 'Kael', condicion: larga, poner: false }),
    });
    expect(quitada.failed).toBeUndefined();
    expect(game.pcs.get('pc1')!.conditions.some((entry) => entry.name === larga)).toBe(false);
  });

  test('apodo describe singular y sin artículo', () => {
    const { game } = setup();
    const iniciar = toolDefs(game).find((tool) => tool.name === 'iniciar_combate')!;
    const parameters = iniciar.parameters as {
      properties: {
        adversarios: {
          items: { properties: { apodo: { description: string } } };
        };
      };
    };
    expect(parameters.properties.adversarios.items.properties.apodo.description).toBe(
      'Cómo lo llama la historia, en singular y sin artículo: "Mascarita", "Zarza de la Dama".',
    );
  });

  test('runTool valida tolerante, espera y devuelve errores claros', () => {
    const { game, base } = setup();
    const broken = runTool(game, { id: 'x', name: 'pedir_tirada', arguments: '{roto' });
    expect(JSON.parse(broken.result).error).toMatch(/JSON/i);
    expect(broken.waits).toBeUndefined();

    const result = runTool(game, {
      id: 'c1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael',
        rasgo: 'Agilidad',
        dificultad: '11',
        motivo: 'Saltar',
        tipo: 'Acción',
        experiencias: 'Valiente',
      }),
    });
    expect(result.waits).toBe(true);
    expect(game.c.turn.pending?.type).toBe('roll');
    if (game.c.turn.pending?.type === 'roll') {
      expect(game.c.turn.pending.trait).toBe('agility');
      expect(game.c.turn.pending.difficulty).toBe(11);
      expect(game.c.turn.pending.suggested).toEqual(['Valiente']);
    }
    base.update('camp1', (g) => {
      g.c.turn.pending = null;
      g.c.turn.queue = [];
    });

    const badAttack = runTool(game, {
      id: 'c2',
      name: 'atacar',
      arguments: JSON.stringify({ personaje: 'Kael', objetivos: ['Nadie'] }),
    });
    expect(JSON.parse(badAttack.result).error).toMatch(/No se encontró/);

    const adjust = runTool(game, {
      id: 'c3',
      name: 'ajustar',
      arguments: JSON.stringify({ objetivo: 'Kael', recurso: 'PV', cantidad: '-2', causa: 'Prueba' }),
    });
    expect(adjust.result).toContain('Kael');
    expect(game.pcs.get('pc1')!.marks.hp).toBe(2);

    const condition = runTool(game, {
      id: 'c4',
      name: 'condicion',
      arguments: JSON.stringify({ objetivo: 'Kael', condicion: 'Vulnerable', poner: 'sí' }),
    });
    expect(condition.result).toContain('Vulnerable');
    expect(game.pcs.get('pc1')!.conditions.some((entry) => entry.id === 'vulnerable')).toBe(true);

    const suggest = runTool(game, {
      id: 'c5',
      name: 'sugerir',
      arguments: JSON.stringify({ opciones: 'Entrar\nRodear\nLlamar' }),
    });
    expect(suggest.end).toBe(true);
    expect(game.c.turn.suggestions).toEqual(['Entrar', 'Rodear', 'Llamar']);

    const search = runTool(game, {
      id: 'c6',
      name: 'buscar_adversarios',
      arguments: JSON.stringify({ rango: '1' }),
    });
    expect(search.result).toContain('Bandido');
    expect(search.result.split('\n').length).toBeLessThanOrEqual(8);
  });

  test('pedir_tirada tolera daño de reacción y condición', () => {
    const { game } = setup();
    const out = runTool(game, {
      id: 'r1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael',
        rasgo: 'instinto',
        dificultad: 12,
        motivo: 'Esquivar la red',
        tipo: 'reacción',
        dano: { formula: '1d6', tipo: 'físico', directo: true },
        condicion: 'apresado',
        mitad_si_logra: true,
      }),
    });
    expect(out.waits).toBe(true);
    const pending = game.c.turn.pending;
    expect(pending?.type).toBe('roll');
    if (pending?.type === 'roll') {
      expect(pending.kind).toBe('reaction');
      expect(pending.threat?.damage?.direct).toBe(true);
      expect(pending.threat?.onSave).toBe('half');
      expect(pending.threat?.conditions[0]?.id).toBe('restrained');
    }
  });

  test('tolera claves en singular o plural cuando el valor se acomoda', () => {
    const { game } = setup();
    const base = {
      rasgo: 'Agilidad',
      dificultad: 12,
      motivo: 'Saltar',
      tipo: 'accion',
    };
    const singular = runTool(game, {
      id: 'sp1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({ ...base, personaje: 'Kael' }),
    });
    expect(singular.failed).toBeUndefined();
    expect(singular.waits).toBe(true);
    const pending = game.c.turn.pending;
    expect(pending?.type).toBe('roll');
    if (pending?.type === 'roll') expect(pending.characterId).toBe('pc1');

    const groupGame = setup().game;
    startCombat(groupGame, [{ name: 'Rata gigante', count: 2 }]);
    const rats = groupGame.c.scene.adversaries.map((entry) => entry.id);
    const plural = runTool(groupGame, {
      id: 'sp2',
      name: 'ataque_en_grupo',
      arguments: JSON.stringify({ adversarios: rats, objetivos: ['Kael'] }),
    });
    expect(plural.failed).toBeUndefined();
    expect(plural.result).toContain('Kael');

    const twoGame = setup().game;
    startCombat(twoGame, [{ name: 'Rata gigante', count: 2 }]);
    const twoRats = twoGame.c.scene.adversaries.map((entry) => entry.id);
    const two = runTool(twoGame, {
      id: 'sp3',
      name: 'ataque_en_grupo',
      arguments: JSON.stringify({ adversarios: twoRats, objetivos: ['Kael', 'Nia'] }),
    });
    expect(two.failed).toBe(true);
    expect(JSON.parse(two.result).error).toContain('sobra «objetivos»');

    const both = runTool(game, {
      id: 'sp4',
      name: 'pedir_tirada',
      arguments: JSON.stringify({ ...base, personaje: 'Kael', personajes: ['Kael'] }),
    });
    expect(both.failed).toBe(true);
    expect(JSON.parse(both.result).error).toContain('sobra «personaje»');

    const invented = runTool(game, {
      id: 'sp5',
      name: 'pedir_tirada',
      arguments: JSON.stringify({ ...base, personajes: 'Kael', personajil: 'Kael' }),
    });
    expect(invented.failed).toBe(true);
    expect(JSON.parse(invented.result).error).toContain('sobra «personajil»');

  });

  test('parámetros que faltan o sobran dan error con nombre y lista de válidos', () => {
    const { game } = setup();
    const missing = runTool(game, {
      id: 'x1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({ personajes: 'Kael', rasgo: 'Agilidad', dificultad: 12, tipo: 'accion' }),
    });
    expect(missing.failed).toBe(true);
    expect(missing.result).toContain('falta');
    expect(missing.result).toContain('motivo');
    expect(missing.result).toContain('personajes');
    const extra = runTool(game, {
      id: 'x2',
      name: 'anotar',
      arguments: JSON.stringify({ tipo: 'hecho', titulo: 'X', texto: 'Y', quitar: true }),
    });
    expect(extra.failed).toBe(true);
    expect(extra.result).toContain('sobra');
    expect(extra.result).toContain('quitar');
    expect(extra.result).toContain('titulo');
    const condition = runTool(game, {
      id: 'x3',
      name: 'condicion',
      arguments: JSON.stringify({ objetivo: 'Kael', condicion: 'Vulnerable', quitar: true }),
    });
    expect(condition.failed).toBe(true);
    expect(condition.result).toContain('quitar');
    expect(condition.result).toContain('poner');
  });

  test('definiciones estables, sin enum de personas, y buscar_adversarios en español', () => {
    const { game } = setup();
    const before = JSON.stringify(toolDefs(game));
    game.pcs.set('pc2', makePc('pc2', 'Otra'));
    game.c.journal.push({ id: 'j', kind: 'place', title: 'Sitio', text: 'x', state: '', knownBy: '', secret: false, portrait: null, updatedAt: '' });
    expect(JSON.stringify(toolDefs(game))).toBe(before);
    const tools = toolDefs(game);
    expect(JSON.stringify(tools)).not.toContain('enum":["Kael"');
    const danar = tools.find((tool) => tool.name === 'danar')!;
    expect(danar.description).toContain('caída, trampa, fuego');
    for (const tool of tools) {
      expect(tool.description).not.toContain('\n');
      expect(tool.description.toLowerCase()).toContain('no la uses');
    }
    const search = runTool(game, { id: 'b1', name: 'buscar_adversarios', arguments: JSON.stringify({ tipo: 'esbirro' }) });
    expect(search.result).toContain('esbirro');
    expect(search.result).not.toContain('minion');
  });

  test('usar_rasgo rechaza una vez lo ya aplicado por la mesa y deja pasar la repetición', () => {
    const kael = makePc('pc1', 'Kael');
    const nia = makePc('pc2', 'Nia');
    const game = gameWith([kael, nia], [1, 2, 3, 4, 5, 6]);
    const context = {
      input: 'Kael usa Curar. Kael gasta 1 de Esperanza.',
      results: [] as string[],
      rejected: [] as string[],
    };
    const first = runTool(
      game,
      {
        id: 'u1',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Curar' }),
      },
      context,
    );
    expect(first.failed).toBe(true);
    expect(first.result).toBe(
      'La mesa ya aplicó: Kael usa Curar. Nárralo; si es otro uso distinto, repite la llamada.',
    );
    expect(game.pcs.get('pc1')!.hope).toBe(2);

    const repeated = runTool(
      game,
      {
        id: 'u2',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Curar' }),
      },
      context,
    );
    expect(repeated.failed).toBeUndefined();
    expect(game.pcs.get('pc1')!.hope).toBe(1);

    const otherCharacter = runTool(
      game,
      {
        id: 'u3',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Nia', rasgo: 'Curar' }),
      },
      { input: context.input, results: [], rejected: [] },
    );
    expect(otherCharacter.failed).toBeUndefined();
    expect(game.pcs.get('pc2')!.hope).toBe(1);

    const otherCard = runTool(
      game,
      {
        id: 'u4',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Tajo' }),
      },
      { input: context.input, results: [], rejected: [] },
    );
    expect(otherCard.failed).toBeUndefined();
    expect(game.c.turn.pending?.type).toBe('roll');
  });

  test('usar_rasgo compara el nombre completo y también mira resultados de herramientas', () => {
    const pack = makePartidaPack();
    const slash = pack.cards.find((card) => card.id === 'slash')!;
    slash.feature.name = 'Golpe doble';
    slash.feature.actions![0]!.name = 'Golpe doble';
    const heal = pack.cards.find((card) => card.id === 'heal')!;
    heal.feature.name = 'Golpe';
    heal.feature.actions![0]!.name = 'Golpe';
    const game = gameWith([makePc('pc1', 'Kael')], [1, 2, 3, 4, 5, 6], { pack });

    const notBlocked = runTool(
      game,
      {
        id: 'g1',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Golpe' }),
      },
      {
        input: 'Kael usa Golpe doble. Kael gasta 1 de Esperanza.',
        results: [],
        rejected: [],
      },
    );
    expect(notBlocked.failed).toBeUndefined();
    expect(game.pcs.get('pc1')!.hope).toBe(1);

    const fromResult = runTool(
      game,
      {
        id: 'g2',
        name: 'usar_rasgo',
        arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Golpe' }),
      },
      { input: 'Otra cosa.', results: ['Kael usa Golpe. Kael gasta 1 de Esperanza.'], rejected: [] },
    );
    expect(fromResult.failed).toBe(true);
    expect(fromResult.result).toContain('La mesa ya aplicó: Kael usa Golpe.');
    expect(game.pcs.get('pc1')!.hope).toBe(1);
  });

  test('runTool usar_rasgo encuentra carta y mueve, y danar puede esperar', () => {
    const { game, base } = setup();
    liveBandit(game);
    const use = runTool(game, {
      id: 'u1',
      name: 'usar_rasgo',
      arguments: JSON.stringify({ personaje: 'Kael', rasgo: 'Tajo', objetivos: 'Bandido' }),
    });
    expect(use.result).toContain('Kael');
    expect(use.waits).toBe(true);
    base.update('camp1', (g) => {
      g.c.turn.pending = null;
      g.c.turn.queue = [];
    });
    const move = runTool(game, {
      id: 'm1',
      name: 'mover',
      arguments: JSON.stringify({ quien: 'Bandido', distancia: 'Muy cerca', con: 'Kael' }),
    });
    expect(move.result).toContain('Bandido');
    expect(game.c.scene.adversaries[0]!.range).toBe('veryClose');
    expect(game.c.scene.adversaries[0]!.engaged).toEqual(['pc1']);

    const damage = runTool(game, {
      id: 'd1',
      name: 'danar',
      arguments: JSON.stringify({ objetivo: 'Kael', formula: '1d6+1', tipo: 'Físico', causa: 'Trampa' }),
    });
    expect(damage.result).toContain('Kael');
    expect(damage.waits).toBe(true);
  });

  test('mover con con sin distancia queda cuerpo a cuerpo y motivo sobrante se ignora', () => {
    const { game } = setup();
    liveBandit(game);
    const close = runTool(game, {
      id: 'm2',
      name: 'mover',
      arguments: JSON.stringify({ quien: 'Bandido', con: 'Kael' }),
    });
    expect(close.failed).toBeUndefined();
    expect(game.c.scene.adversaries[0]!.range).toBe('melee');
    expect(game.c.scene.adversaries[0]!.engaged).toEqual(['pc1']);

    const noTarget = runTool(game, {
      id: 'm3',
      name: 'mover',
      arguments: JSON.stringify({ quien: 'Bandido' }),
    });
    expect(noTarget.failed).toBe(true);
    expect(JSON.parse(noTarget.result).error).toBe('Indica la distancia o la casilla.');

    const other = setup();
    liveBandit(other.game);
    const withMotivo = runTool(other.game, {
      id: 'a1',
      name: 'activar_adversario',
      arguments: JSON.stringify({
        adversario: 'Bandido',
        accion: 'ataque',
        objetivos: ['Kael'],
        motivo: 'Atacar por sorpresa',
      }),
    });
    expect(withMotivo.failed).toBeUndefined();

    const otherExtra = runTool(other.game, {
      id: 'a2',
      name: 'activar_adversario',
      arguments: JSON.stringify({
        adversario: 'Bandido',
        accion: 'ataque',
        objetivos: ['Kael'],
        causa: 'Atacar por sorpresa',
      }),
    });
    expect(otherExtra.failed).toBe(true);
    expect(JSON.parse(otherExtra.result).error).toContain('sobra «causa»');

    const numericMotivo = runTool(other.game, {
      id: 'a3',
      name: 'activar_adversario',
      arguments: JSON.stringify({
        adversario: 'Bandido',
        accion: 'ataque',
        objetivos: ['Kael'],
        motivo: 3,
      }),
    });
    expect(numericMotivo.failed).toBe(true);
    expect(JSON.parse(numericMotivo.result).error).toContain('sobra «motivo»');

    const mover = toolDefs(game).find((tool) => tool.name === 'mover')!;
    const properties = (mover.parameters as { properties: { distancia: { description: string } } }).properties;
    expect(properties.distancia.description).toContain('si falta');
    expect(properties.distancia.description).toContain('cuerpo a cuerpo');
  });
});

describe('sugerencia de personaje', () => {
  test('devuelve solo los campos pedidos y los recorta a sus topes', async () => {
    const pack = makePartidaPack();
    const ix = indexContent(pack);
    const pc = makePc('pc1', 'Kael');
    const draft = {
      classId: pc.classId,
      subclassId: pc.subclassId,
      ancestryId: pc.ancestryId,
      communityId: pc.communityId,
      cardIds: pc.cards.map((card) => card.id),
      experiences: ['', ''],
      background: [{ q: '¿De dónde vienes?', a: '' }],
      connections: [{ q: '¿A quién protegerías?', a: '', withId: null }],
    };
    const llm = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_personaje',
            arguments: JSON.stringify({
              nombre: 'N'.repeat(80),
              aspecto: 'A'.repeat(500),
              experiencias: ['X'.repeat(90), 'Y'.repeat(90)],
              respuestas: ['R'.repeat(500)],
            }),
          },
        ],
      },
    ]);
    const result = await suggestCharacter(llm, draft, ['nombre', 'aspecto'], ix, ['Alba', 'Bruno']);
    expect(Object.keys(result).sort()).toEqual(['aspecto', 'nombre']);
    expect(result.nombre!.length).toBe(CHARACTER_LIMITS.nombre);
    expect(result.aspecto!.length).toBe(CHARACTER_LIMITS.aspecto);
    expect(result.experiencias).toBeUndefined();
    expect(result.respuestas).toBeUndefined();
    expect(llm.requests[0]!.messages[0]!.content).toContain('Ayudas a un jugador a completar su personaje');
    expect(llm.requests[0]!.opts?.tools?.[0]!.name).toBe('entregar_personaje');
    expect(llm.requests[0]!.opts?.effort).toBeUndefined();

    const llm2 = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_personaje',
            arguments: JSON.stringify({
              experiencias: ['E'.repeat(90), 'F'.repeat(90)],
            }),
          },
        ],
      },
    ]);
    const onlyExp = await suggestCharacter(llm2, draft, ['experiencias'], ix, []);
    expect(Object.keys(onlyExp)).toEqual(['experiencias']);
    expect(onlyExp.experiencias).toHaveLength(2);
    expect(onlyExp.experiencias!.every((entry) => entry.length <= 60)).toBe(true);
  });
});

describe('preparación', () => {
  test('guarda el plan, pone título y abre la partida; si falla vuelve a lobby', async () => {
    const { game, base } = setup();
    game.c.title = '';
    const llm = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_plan',
            arguments: JSON.stringify({
              titulo: 'El faro de sal',
              gancho: 'Algo llama bajo el agua.',
              mundo: 'Un puerto pequeño.',
              situacion: 'La marea sube.',
              frentes: ['El faro'],
              secretos: ['La llave'],
              pnj: ['Mira'],
              lugares: ['El muelle'],
              escena_inicial: 'Despertáis en el muelle.',
              adversarios: ['Bandido'],
              tono: 'Intriga salada.',
            }),
          },
        ],
      },
      { text: 'Abres los ojos al pie del faro.' },
    ]);
    base.llm = llm;
    const turns = createTurns(base);
    const ok = await prepareCampaign({ ...base, llm, begin: turns.begin }, game.c.id);
    expect(ok.ok).toBe(true);
    expect(base.game.c.secret.plan).toContain('El faro de sal');
    expect(base.game.c.title).toBe('El faro de sal');
    expect(base.game.c.status).toBe('playing');
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.messages.some((message) => message.content.includes(INITIAL_PLAY))).toBe(true);
    expect(base.list.some((message) => message.kind === 'gm')).toBe(true);

    // Fallo de preparación: vuelve a lobby con error.
    const otherPc = makePc('pc1', 'Kael');
    const other = gameWith([otherPc]);
    const otherBase = createFakeBase(other);
    const failing = scriptedLlm([
      { error: new Error('sin plan') },
      { error: new Error('sin plan') },
      { error: new Error('sin plan') },
    ]);
    otherBase.llm = failing;
    const bad = await prepareCampaign({ ...otherBase, llm: failing }, other.c.id);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe('No se pudo preparar la partida. Inténtalo de nuevo.');
    expect(otherBase.game.c.status).toBe('lobby');
    expect(otherBase.game.c.turn.error).toBe('No se pudo preparar la partida. Inténtalo de nuevo.');
    expect(otherBase.game.c.turn.error).not.toContain('sin plan');
  });
});

describe('ajustes del DJ 07c: listas y grupo', () => {
  test('listas: arreglos elemento por elemento; textos sueltos según el campo', () => {
    const { game } = setup();
    const suggestions = runTool(game, {
      id: 'l1',
      name: 'sugerir',
      arguments: JSON.stringify({
        opciones: [
          'Le ofrezco agua, sin soltar el hacha',
          'Abro la puerta y espero',
          'Grito su nombre',
          'Cuarta que sobra',
        ],
      }),
    });
    expect(suggestions.end).toBe(true);
    expect(game.c.turn.suggestions).toEqual([
      'Le ofrezco agua, sin soltar el hacha',
      'Abro la puerta y espero',
      'Grito su nombre',
    ]);

    const ones = runTool(game, {
      id: 'l2',
      name: 'sugerir',
      arguments: JSON.stringify({ opciones: 'Abro la puerta y espero, sin soltar el hacha' }),
    });
    expect(ones.end).toBe(true);
    expect(game.c.turn.suggestions).toEqual(['Abro la puerta y espero, sin soltar el hacha']);

    const lines = runTool(game, {
      id: 'l3',
      name: 'sugerir',
      arguments: JSON.stringify({ opciones: 'Uno\nDos;Tres\nCuatro' }),
    });
    expect(lines.end).toBe(true);
    expect(game.c.turn.suggestions).toEqual(['Uno', 'Dos', 'Tres']);

    const onlyTwo = runTool(game, {
      id: 'l4',
      name: 'sugerir',
      arguments: JSON.stringify({ opciones: ['Una', 'Dos'] }),
    });
    expect(onlyTwo.end).toBe(true);
    expect(game.c.turn.suggestions).toEqual(['Una', 'Dos']);

    const exp = runTool(game, {
      id: 'l5',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael',
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Saltar',
        tipo: 'accion',
        experiencias: 'Valiente y Audaz; Otra',
      }),
    });
    expect(exp.waits).toBe(true);
    const pending = game.c.turn.pending;
    expect(pending?.type).toBe('roll');
    if (pending?.type === 'roll') {
      expect(pending.suggested).toEqual(['Valiente y Audaz', 'Otra']);
    }
  });

  test('listas de nombres: texto suelto parte por comas y " y "; arreglo se respeta', () => {
    const pc2 = makePc('pc2', 'Nia');
    const game = gameWith([makePc('pc1', 'Kael'), pc2], [1, 2, 3, 4, 5, 6, 7, 8]);
    const out = runTool(game, {
      id: 'n1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael, Nia y Otra',
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Correr',
        tipo: 'accion',
      }),
    });
    expect(out.failed).toBe(true);
    expect(out.result).toContain('Otra');

    const two = gameWith([makePc('pc1', 'Kael'), pc2], [1, 2, 3, 4, 5, 6, 7, 8]);
    const ok = runTool(two, {
      id: 'n2',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: 'Kael y Nia',
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Correr',
        tipo: 'accion',
      }),
    });
    expect(ok.waits).toBe(true);
    expect(two.c.turn.pending?.type).toBe('roll');
    expect(two.c.turn.queue?.length).toBe(1);

    const kept = gameWith([makePc('pc1', 'Kael'), pc2], [1, 2, 3, 4, 5, 6, 7, 8]);
    const arrayOne = runTool(kept, {
      id: 'n3',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Kael, Nia'],
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Correr',
        tipo: 'accion',
      }),
    });
    expect(arrayOne.failed).toBe(true);
  });

  test('pedir_tirada de grupo con encabeza y rasgos va a askRoll y fuerza acción', () => {
    const kael = makePc('pc1', 'Kael');
    const nia = makePc('pc2', 'Nia');
    const game = gameWith([kael, nia], [1, 2, 3, 4, 5, 6, 7, 8]);
    const out = runTool(game, {
      id: 'g1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Kael', 'Nia'],
        rasgo: 'Agilidad',
        encabeza: 'Kael',
        rasgos: [{ personaje: 'Nia', rasgo: 'Instinto' }],
        dificultad: 12,
        motivo: 'Cruzar el abismo',
        tipo: 'reaccion',
      }),
    });
    expect(out.waits).toBe(true);
    const all = [game.c.turn.pending, ...(game.c.turn.queue ?? [])].filter(
      (entry): entry is NonNullable<typeof entry> => entry !== null,
    );
    expect(all).toHaveLength(2);
    const leader = all.find((entry) => entry.type === 'roll' && entry.kind === 'action');
    const other = all.find((entry) => entry.type === 'roll' && entry.kind === 'reaction');
    expect(leader?.type).toBe('roll');
    expect(other?.type).toBe('roll');
    if (leader?.type === 'roll' && other?.type === 'roll') {
      expect(leader.characterId).toBe('pc1');
      expect(leader.trait).toBe('agility');
      expect(other.characterId).toBe('pc2');
      expect(other.trait).toBe('instinct');
      expect(leader.group?.leaderId).toBe('pc1');
      expect(other.group?.leaderId).toBe('pc1');
    }
  });
});

describe('ajustes del DJ 07c: reintentos, esfuerzo y plan', () => {
  const fullPlan = {
    titulo: 'El faro de sal',
    gancho: 'Algo llama bajo el agua.',
    mundo: 'Un puerto pequeño.',
    situacion: 'La marea sube.',
    frentes: ['El faro'],
    secretos: ['La llave'],
    pnj: ['Mira'],
    lugares: ['El muelle'],
    escena_inicial: 'Despertáis en el muelle.',
    adversarios: ['Bandido'],
    tono: 'Intriga salada.',
  };

  test('suggestCharacter reintenta un 429 y pide el effort recibido', async () => {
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
    const busy = new LlmError('ocupado', { retry: true, busy: true });
    const llm = scriptedLlm([
      { error: busy },
      { calls: [{ name: 'entregar_personaje', arguments: JSON.stringify({ nombre: 'Nia' }) }] },
    ]);
    const result = await suggestCharacter(llm, draft, 'nombre', ix, [], 'high');
    expect(result.nombre).toBe('Nia');
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.opts?.effort).toBe('high');
  });

  test('prepareCampaign usa effort, maxMs 420000 y reintenta 429', async () => {
    const { game, base } = setup();
    const sleeps: number[] = [];
    const busy = new LlmError('ocupado', { retry: true, busy: true });
    const llm = scriptedLlm([
      { error: busy },
      { calls: [{ name: 'entregar_plan', arguments: JSON.stringify(fullPlan) }] },
    ]);
    base.llm = llm;
    const result = await prepareCampaign(
      { ...base, llm, effort: 'high', sleep: async (ms) => { sleeps.push(ms); } },
      game.c.id,
    );
    expect(result.ok).toBe(true);
    expect(llm.requests).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
    expect(llm.requests[1]!.opts?.effort).toBe('high');
    expect(llm.requests[1]!.opts?.maxMs).toBe(420_000);
    const tool = llm.requests[0]!.opts?.tools?.[0] as { parameters?: { required?: string[] } };
    const required = tool.parameters?.required ?? [];
    expect(required).toEqual(expect.arrayContaining(['titulo', 'gancho', 'mundo', 'situacion', 'frentes', 'secretos', 'pnj', 'lugares', 'escena_inicial', 'tono']));
    expect(required).not.toContain('adversarios');
  });

  test('plan incompleto se pide una segunda vez diciendo qué falta y se acepta lo que haya', async () => {
    const { game, base } = setup();
    const partial = { titulo: 'Faro parcial', gancho: 'G', mundo: 'M', situacion: 'S', frentes: [], secretos: ['X'], pnj: ['P'], lugares: ['L'], escena_inicial: 'E', tono: '' };
    const llm = scriptedLlm([
      { calls: [{ name: 'entregar_plan', arguments: JSON.stringify(partial) }] },
      { calls: [{ name: 'entregar_plan', arguments: JSON.stringify(fullPlan) }] },
    ]);
    base.llm = llm;
    const ok = await prepareCampaign({ ...base, llm }, game.c.id);
    expect(ok.ok).toBe(true);
    expect(llm.requests).toHaveLength(2);
    const secondRequest = JSON.stringify(llm.requests[1]!.messages);
    expect(secondRequest).toContain('frentes');
    expect(secondRequest).toContain('tono');
    expect(ok.plan).toContain('El faro de sal');

    const still = gameWith([makePc('pc1', 'Kael')]);
    const stillBase = createFakeBase(still);
    const llm2 = scriptedLlm([
      { calls: [{ name: 'entregar_plan', arguments: JSON.stringify({ ...partial, tono: 'Tono' }) }] },
      { calls: [{ name: 'entregar_plan', arguments: JSON.stringify({ gancho: 'Gancho final' }) }] },
    ]);
    stillBase.llm = llm2;
    const accepted = await prepareCampaign({ ...stillBase, llm: llm2 }, still.c.id);
    expect(accepted.ok).toBe(true);
    expect(llm2.requests).toHaveLength(2);
    expect(accepted.plan).toContain('Faro parcial');
    expect(accepted.plan).toContain('Gancho final');
  });
});

describe('configuración y sugerencias del DJ', () => {
  test('sin LLM_EFFORT la configuración no pide nivel; con LLM_EFFORT=low da low', () => {
    expect(readConfig({}).llmEffort).toBe('');
    expect(readConfig({ LLM_EFFORT: 'low' }).llmEffort).toBe('low');
  });

  test('las sugerencias mandan el effort recibido y lo omiten si no llega', async () => {
    const first = setup();
    const llm = scriptedLlm([
      {
        purpose: 'sugerencias',
        calls: [{ name: 'sugerir', arguments: JSON.stringify({ opciones: ['Uno', 'Dos'] }) }],
      },
    ]);
    const ok = await updateSuggestions({ ...first.base, llm, effort: 'high' }, first.game.c.id);
    expect(ok).toBe(true);
    expect(llm.requests[0]!.opts?.effort).toBe('high');
    expect(llm.requests[0]!.opts?.maxMs).toBe(90_000);
    expect(first.game.c.turn.suggestions).toEqual(['Uno', 'Dos']);

    const second = setup();
    const llm2 = scriptedLlm([
      {
        purpose: 'sugerencias',
        calls: [{ name: 'sugerir', arguments: JSON.stringify({ opciones: ['Tres'] }) }],
      },
    ]);
    const ok2 = await updateSuggestions({ ...second.base, llm: llm2 }, second.game.c.id);
    expect(ok2).toBe(true);
    expect(llm2.requests[0]!.opts?.effort).toBeUndefined();
    expect(llm2.requests[0]!.opts?.maxMs).toBe(90_000);
  });
});

describe('una tirada por jugada en herramientas', () => {
  test('el grupo cuenta por personaje y tipo, y las tiradas sobrantes no se crean', () => {
    const kael = makePc('pc1', 'Kael');
    const nia = makePc('pc2', 'Nia');
    const game = gameWith([kael, nia], [1, 2, 3, 4, 5, 6, 7, 8]);
    const context = {
      rolled: [] as Array<{ characterId: string; kind: 'action' | 'reaction' }>,
    };
    const group = runTool(game, {
      id: 'g1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Kael', 'Nia'],
        rasgo: 'Agilidad',
        encabeza: 'Kael',
        dificultad: 12,
        motivo: 'Cruzar el abismo',
        tipo: 'reaccion',
      }),
    }, context);
    expect(group.waits).toBe(true);
    expect(context.rolled).toEqual([
      { characterId: 'pc1', kind: 'action' },
      { characterId: 'pc2', kind: 'reaction' },
    ]);

    game.c.turn.pending = null;
    game.c.turn.queue = [];
    const duplicate = runTool(game, {
      id: 'g2',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Nia'],
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Otra vez',
        tipo: 'reaccion',
      }),
    }, context);
    expect(duplicate.failed).toBe(true);
    expect(duplicate.result).toContain('Nia ya tiró en esta jugada.');
    expect(duplicate.result).not.toContain('usa tipo reaccion');
    expect(game.c.turn.pending).toBeNull();

    const kaelReaction = runTool(game, {
      id: 'g3',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Kael'],
        rasgo: 'Instinto',
        dificultad: 12,
        motivo: 'Resistir',
        tipo: 'reaccion',
      }),
    }, context);
    expect(kaelReaction.waits).toBe(true);
    expect(context.rolled).toContainEqual({ characterId: 'pc1', kind: 'reaction' });
  });

  test('atacar no gasta ni bloquea la tirada pedida en la misma jugada', () => {
    const { game } = setup();
    liveBandit(game);
    const context = {
      rolled: [] as Array<{ characterId: string; kind: 'action' | 'reaction' }>,
    };
    const attack = runTool(game, {
      id: 'at1',
      name: 'atacar',
      arguments: JSON.stringify({ personaje: 'Kael', objetivos: ['Bandido'] }),
    }, context);
    expect(attack.waits).toBe(true);
    expect(context.rolled).toEqual([]);
    game.c.turn.pending = null;
    game.c.turn.queue = [];
    const asked = runTool(game, {
      id: 'rt1',
      name: 'pedir_tirada',
      arguments: JSON.stringify({
        personajes: ['Kael'],
        rasgo: 'Agilidad',
        dificultad: 12,
        motivo: 'Saltar',
        tipo: 'accion',
      }),
    }, context);
    expect(asked.waits).toBe(true);
    expect(context.rolled).toEqual([{ characterId: 'pc1', kind: 'action' }]);
  });
});

