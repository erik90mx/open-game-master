import { describe, expect, test } from 'vitest';
import type {
  AdversaryView,
  Board,
  BoardToken,
  CampaignView,
  Range,
  Sheet,
} from '../src/shared/types.ts';
import { RANGES } from '../src/shared/types.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { viewOf } from '../src/engine/view.ts';
import { placeToHit, refreshBoard, rivalBlockers } from '../src/engine/table-board.ts';
import { spotToHit, walkable, gap } from '../src/engine/board.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import {
  alcance,
  bloqueadoresDe,
  caras,
  centroInicial,
  coberturaDeAtaque,
  motivoSinAlcance,
  necesitaAcercarse,
  puedeCaminar,
  rutaHasta,
  vistaDeTablero,
} from '../src/web/table/tablero.ts';
import {
  blancosDeAtaque,
  blancosDeAdversarios,
  opcionesDeMano,
} from '../src/web/table/reglas.ts';
import { leerIntencion, marcarCasilla, quitarCasilla } from '../src/web/table/intencion.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function flatBoard(width = 16, height = 12): Board {
  const rows: string[] = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(y === 0 || y === height - 1 ? '#'.repeat(width) : `#${'.'.repeat(width - 2)}#`);
  }
  return {
    id: 't-prueba',
    theme: 'field',
    ambient: 'bright',
    width,
    height,
    terrain: rows.join(''),
    lights: [],
    tokens: [],
    from: {},
  };
}

function poner(board: Board, token: BoardToken): void {
  const existente = board.tokens.find((entrada) => entrada.id === token.id);
  if (existente) {
    existente.x = token.x;
    existente.y = token.y;
  } else {
    board.tokens.push({ ...token });
  }
  board.from[token.id] = { x: token.x, y: token.y };
}

function armar(g: ReturnType<typeof makePartidaGame>, posiciones: Record<string, { x: number; y: number }>, board = flatBoard()): Board {
  for (const pc of g.pcs.values()) {
    const pos = posiciones[pc.id] ?? { x: 1, y: 1 };
    poner(board, { id: pc.id, kind: 'pc', x: pos.x, y: pos.y });
  }
  for (const adv of g.c.scene.adversaries) {
    const pos = posiciones[adv.id] ?? { x: 3, y: 1 };
    poner(board, { id: adv.id, kind: 'enemy', x: pos.x, y: pos.y });
  }
  g.c.scene.board = board;
  refreshBoard(g);
  return board;
}

function vistaDe(g: ReturnType<typeof makePartidaGame>): CampaignView {
  return viewOf(g.c, g.pcs, g.ix);
}

describe('vista de tablero', () => {
  test('convierte sin niebla, fichas, salud, condiciones, turno y alcance', () => {
    const ana = makePc('p1', 'Ana', { portrait: '/ana.png' });
    const beto = makePc('p2', 'Beto', { status: 'down', portrait: '/beto.png' });
    const g = makePartidaGame([ana, beto]);
    startCombat(g, [{ name: 'Bandido' }, { name: 'Rata gigante' }], 'Cueva', 'cave');
    const [bandido, rata] = g.c.scene.adversaries;
    bandido.portrait = '/bandido.png';
    bandido.hp = 3;
    bandido.hpMax = 5;
    bandido.conditions = [
      { id: 'restrained', name: 'Restrained', until: '', from: '', scene: false },
      { id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false },
    ];
    rata.defeated = true;
    g.c.scene.board = undefined;
    const board = flatBoard(10, 8);
    board.lights = [{ x: 2, y: 2, radius: 4 }];
    board.theme = 'cave';
    board.ambient = 'dim';
    armar(g, { p1: { x: 1, y: 1 }, p2: { x: 2, y: 2 }, [bandido.id]: { x: 5, y: 1 }, [rata.id]: { x: 6, y: 1 } }, board);
    g.c.turn.status = 'thinking';
    g.c.turn.activated = [rata.id, bandido.id];

    const view = vistaDe(g);
    const vista = vistaDeTablero(view, 'p1');

    expect(vista.mapId).toBe(board.id);
    expect(vista.width).toBe(10);
    expect(vista.height).toBe(8);
    expect(vista.theme).toBe('cave');
    expect(vista.ambient).toBe('dim');
    expect(vista.outdoors).toBe(false);
    expect(vista.terrain).toBe(board.terrain);
    expect(vista.backdrop).toBeNull();
    expect(vista.skin).toEqual({ id: '', bind: {} });
    expect(vista.fullVision).toBe(true);
    expect(vista.board).toBe('fight');
    expect(vista.visible).toEqual(Array.from({ length: 80 }, (_, i) => i));
    expect(vista.explored).toEqual(Array.from({ length: 80 }, (_, i) => i));
    expect(vista.lights).toEqual([{ x: 2, y: 2, radius: 4 }]);

    expect(vista.tokens.map((t) => t.id).sort()).toEqual(['p1', 'p2', bandido.id].sort());
    const propio = vista.tokens.find((t) => t.id === 'p1')!;
    const caido = vista.tokens.find((t) => t.id === 'p2')!;
    const enemigo = vista.tokens.find((t) => t.id === bandido.id)!;
    expect(propio).toMatchObject({ kind: 'pc', refId: 'p1', name: 'Ana', mine: true, down: false });
    expect(caido).toMatchObject({ kind: 'pc', refId: 'p2', name: 'Beto', mine: false, down: true });
    expect(enemigo).toMatchObject({ kind: 'enemy', refId: bandido.id, name: 'Bandido', mine: false });
    expect(vista.tokens.some((t) => t.id === rata.id)).toBe(false);
    expect(vista.tokenHealth[bandido.id]).toBe('scratched');
    expect(vista.tokenConditions[bandido.id]).toEqual([
      { id: 'restrained', label: 'Apresado' },
      { id: 'vulnerable', label: 'Vulnerable' },
    ]);
    expect(vista.myTokenId).toBe('p1');
    expect(vista.round).toBe(1);
    expect(vista.turn).toEqual({ tokenId: bandido.id, round: 1 });
    expect(vista.currentTurnName).toBe('Bandido');
    expect(vista.edges).toEqual({});
    expect(vista.targets).toEqual({});
    expect(vista.intents).toEqual([]);
    expect(vista.spellZones).toEqual([]);
    expect(vista.labels).toEqual([]);
    expect(vista.drawings).toEqual([]);
    expect(vista.tokenAuras).toEqual({});
    expect(vista.tokenFootprint).toEqual({});
    expect(vista.tokenElevation).toEqual({});
    expect(vista.budgetLeft).toBe(0);

    expect(vista.reachable).toEqual([]);

    g.c.turn.status = 'idle';
    const reposo = vistaDe(g);
    const enReposo = vistaDeTablero(reposo, 'p1');
    expect(enReposo.turn).toBeNull();
    expect(enReposo.currentTurnName).toBe('');
    const esperado = [...walkable(board, 'p1', bloqueadoresDe(reposo)).keys()].sort((a, b) => a - b);
    expect(enReposo.reachable).toEqual(esperado);

    // Cuevas e interiores no son exteriores; el resto sí.
    board.theme = 'interior';
    expect(vistaDeTablero(vistaDe(g), 'p1').outdoors).toBe(false);
    board.theme = 'field';
    expect(vistaDeTablero(vistaDe(g), 'p1').outdoors).toBe(true);

    expect(caras(view)).toEqual(
      new Map([
        ['p1', '/ana.png'],
        ['p2', '/beto.png'],
        [bandido.id, '/bandido.png'],
      ]),
    );

    // La misma regla que la franja y la crónica: el retrato de clase cuando no hay uno propio.
    const sinRetrato: CampaignView = {
      ...view,
      characters: view.characters.map((entrada) => ({
        ...entrada,
        character: { ...entrada.character, portrait: null },
      })),
    };
    expect(caras(sinRetrato, (character) => `/clase/${character.classId}.png`)).toEqual(
      new Map([
        ['p1', '/clase/cls.png'],
        ['p2', '/clase/cls.png'],
        [bandido.id, '/bandido.png'],
      ]),
    );
  });

  test('todas las palabras de salud y los caídos que no están derrotados', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = g.c.scene.adversaries[0]!;
    const board = armar(g, { p1: { x: 1, y: 1 }, [adv.id]: { x: 4, y: 1 } });
    const casos: Array<[number, string, boolean]> = [
      [5, 'unharmed', false],
      [3, 'scratched', false],
      [2, 'bloodied', false],
      [1, 'critical', false],
      [0, 'down', true],
    ];
    for (const [hp, palabra, down] of casos) {
      adv.hp = hp;
      adv.hpMax = 5;
      adv.defeated = false;
      refreshBoard(g);
      const vista = vistaDeTablero(vistaDe(g), 'p1');
      expect(vista.tokenHealth[adv.id]).toBe(palabra);
      expect(vista.tokens.find((t) => t.id === adv.id)?.down).toBe(down);
    }
    // Sin tablero en el motor, el alcance se queda vacío y no se puede caminar.
    g.c.scene.board = null;
    const sinTablero = vistaDe(g);
    expect(puedeCaminar(sinTablero, ana).puede).toBe(false);
    expect(board.tokens.length).toBeGreaterThan(0);
  });
});

describe('permisos para caminar, ruta y alcance', () => {
  test('puedeCaminar revisa en pie, Apresado, DJ libre y pendientes', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    startCombat(g, [{ name: 'Bandido' }]);
    const board = armar(g, { p1: { x: 1, y: 1 }, [g.c.scene.adversaries[0]!.id]: { x: 4, y: 1 } });
    const view = vistaDe(g);
    expect(puedeCaminar(view, view.characters[0])).toEqual({ puede: true, motivo: null });
    expect(puedeCaminar(view, 'p1').puede).toBe(true);
    expect(vistaDeTablero(view, 'p1').reachable.length).toBeGreaterThan(0);

    const copia = (cambios: Partial<CampaignView['turn']>): CampaignView => ({ ...view, turn: { ...view.turn, ...cambios } });
    expect(puedeCaminar(copia({ status: 'thinking' }), ana)).toEqual({
      puede: false,
      motivo: 'El DJ está narrando; espera un momento.',
    });
    expect(puedeCaminar(copia({ status: 'writing' }), ana).puede).toBe(false);
    expect(vistaDeTablero(copia({ status: 'writing' }), 'p1').reachable).toEqual([]);

    const pendiente: NonNullable<CampaignView['turn']['pending']> = {
      type: 'roll',
      id: 'r1',
      characterId: 'p1',
      kind: 'action',
      trait: 'agility',
      difficulty: null,
      why: 'Saltar',
      adv: [],
      dis: [],
      mods: [],
      weaponId: null,
      action: null,
      scale: 1,
      targets: [],
      suggested: [],
      helpers: [],
      stakes: null,
      threat: null,
      callId: null,
    };
    expect(puedeCaminar(copia({ pending: pendiente }), ana).motivo).toBe(
      'Hay una espera pendiente de Ana.',
    );
    expect(vistaDeTablero(copia({ pending: pendiente }), 'p1').reachable).toEqual([]);
    expect(puedeCaminar(copia({ queue: [pendiente] }), ana).motivo).toBe('Hay una espera pendiente.');

    const apresado = makePc('p1', 'Ana', {
      conditions: [{ id: 'restrained', name: 'Apresado', until: '', from: '', scene: false }],
    });
    const g2 = makePartidaGame([apresado]);
    startCombat(g2, [{ name: 'Bandido' }]);
    armar(g2, { p1: { x: 1, y: 1 }, [g2.c.scene.adversaries[0]!.id]: { x: 4, y: 1 } });
    const v2 = vistaDe(g2);
    expect(puedeCaminar(v2, v2.characters[0]).motivo).toBe('Ana está Apresado y no puede moverse.');
    expect(vistaDeTablero(v2, 'p1').reachable).toEqual([]);

    const caido = makePc('p1', 'Ana', { status: 'down' });
    const g3 = makePartidaGame([caido]);
    startCombat(g3, [{ name: 'Bandido' }]);
    armar(g3, { p1: { x: 1, y: 1 } });
    const v3 = vistaDe(g3);
    expect(puedeCaminar(v3, v3.characters[0])).toEqual({
      puede: false,
      motivo: 'Ana no puede actuar ahora mismo.',
    });
    expect(board.tokens.some((t) => t.id === 'p1')).toBe(true);
  });

  test('rutaHasta atraviesa compañeros, no termina en su casilla y respeta bloqueadores', () => {
    const board = flatBoard(14, 5);
    poner(board, { id: 'p1', kind: 'pc', x: 1, y: 2 });
    poner(board, { id: 'p2', kind: 'pc', x: 3, y: 2 });
    poner(board, { id: 'e1', kind: 'enemy', x: 7, y: 2 });

    const libre = rutaHasta(board, 'p1', new Set(['e1']), 5, 2);
    expect(libre.path.at(-1)).toEqual({ x: 5, y: 2 });
    expect(libre.casillas).toBe(4);
    expect(libre.palabra).toBe('cerca');

    const lejos = rutaHasta(board, 'p1', new Set(['e1']), 10, 2);
    expect(lejos.path.at(-1)).toEqual({ x: 10, y: 2 });
    expect(lejos.casillas).toBe(9);
    expect(lejos.palabra).toBe('lejos');

    // No se puede terminar donde está un compañero.
    expect(rutaHasta(board, 'p1', new Set(['e1']), 3, 2)).toEqual({
      path: [],
      casillas: 0,
      palabra: '',
    });

    // Un adversario en pie bloquea el paso; la ruta lo rodea.
    poner(board, { id: 'e2', kind: 'enemy', x: 4, y: 2 });
    const rodeo = rutaHasta(board, 'p1', new Set(['e1', 'e2']), 5, 2);
    expect(rodeo.path.some((paso) => paso.x === 4 && paso.y === 2)).toBe(false);
    expect(rodeo.path.at(-1)).toEqual({ x: 5, y: 2 });

    // Un muro no se atraviesa.
    const muro = board.terrain.split('');
    for (let y = 1; y <= 3; y += 1) {
      muro[y * board.width + 5] = '#';
    }
    board.terrain = muro.join('');
    expect(rutaHasta(board, 'p1', new Set(['e1']), 6, 2).path).toEqual([]);
  });

  test('alcance coincide con spotToHit del servidor en 200 posiciones al azar', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    startCombat(g, [{ name: 'Bandido', count: 2 }]);
    const pc = g.pcs.get('p1')!;
    const advs = g.c.scene.adversaries;
    const board = flatBoard(12, 10);
    g.c.scene.board = board;
    g.c.scene.kind = 'combat';
    let semilla = 123456789;
    const azar = (max: number): number => {
      semilla = (semilla * 1664525 + 1013904223) >>> 0;
      return semilla % max;
    };
    const abiertas: Array<{ x: number; y: number }> = [];
    for (let y = 1; y < board.height - 1; y += 1) {
      for (let x = 1; x < board.width - 1; x += 1) abiertas.push({ x, y });
    }
    for (let intento = 0; intento < 200; intento += 1) {
      const usadas = new Set<string>();
      const elegir = (): { x: number; y: number } => {
        for (let vuelta = 0; vuelta < 200; vuelta += 1) {
          const pos = abiertas[azar(abiertas.length)]!;
          const clave = `${pos.x},${pos.y}`;
          if (!usadas.has(clave)) {
            usadas.add(clave);
            return pos;
          }
        }
        return { x: 1, y: 1 };
      };
      const todos: Array<{ id: string; x: number; y: number }> = [{ id: 'p1', ...elegir() }];
      board.tokens = [];
      board.from = {};
      board.tokens.push({ id: 'p1', kind: 'pc', x: todos[0]!.x, y: todos[0]!.y });
      board.from.p1 = { x: todos[0]!.x, y: todos[0]!.y };
      for (const adv of advs) {
        const pos = elegir();
        board.tokens.push({ id: adv.id, kind: 'enemy', x: pos.x, y: pos.y });
        board.from[adv.id] = { x: pos.x, y: pos.y };
        adv.hp = azar(4) === 0 ? 0 : 5;
        adv.hpMax = 5;
        adv.defeated = adv.hp === 0 || azar(10) === 0;
        adv.conditions = [];
      }
      refreshBoard(g);
      const view = vistaDe(g);
      const rango = RANGES[azar(RANGES.length)]! as Range;
      const still = azar(4) === 0;
      const blockers = rivalBlockers(g, pc);
      const esperado = advs
        .filter(
          (adv) =>
            !adv.defeated &&
            spotToHit(board, 'p1', [adv.id], rango, { still, blockers }) !== null,
        )
        .map((adv) => adv.id)
        .sort();
      expect(alcance(view, 'p1', rango, still).sort(), `intento ${intento}`).toEqual(esperado);
    }

    // Y una comprobación puntual contra placeToHit (que sí mueve la ficha).
    const g2 = makePartidaGame([makePc('p1', 'Ana')]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const board2 = armar(g2, {
      p1: { x: 1, y: 3 },
      [g2.c.scene.adversaries[0]!.id]: { x: 5, y: 3 },
    });
    const view2 = vistaDe(g2);
    expect(alcance(view2, 'p1', 'melee', false)).toEqual([g2.c.scene.adversaries[0]!.id]);
    const spot = placeToHit(g2, g2.pcs.get('p1')!, [g2.c.scene.adversaries[0]!.id], 'melee');
    expect(spot).not.toBeNull();
    expect(gap(spot!, { x: 5, y: 3 })).toBeLessThanOrEqual(1);
    expect(board2.tokens.find((token) => token.id === 'p1')!.x).toBe(spot!.x);

    expect(bloqueadoresDe(view2).has(g2.c.scene.adversaries[0]!.id)).toBe(true);
  });

  test('reglas usa el tablero con alcance base, teAcercas y el motivo del más cercano', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = g.c.scene.adversaries[0]!;
    adv.name = 'Lobo';
    const board = armar(g, { p1: { x: 1, y: 5 }, [adv.id]: { x: 10, y: 5 } });
    const view = vistaDe(g);
    const datos = {
      personaje: view.characters[0]!,
      personajes: view.characters,
      adversarios: view.scene.adversaries,
      miedo: view.fear,
      ix: g.ix,
      view,
    };
    const ataqueLejos = opcionesDeMano(datos).find((entrada) => entrada.tipo === 'ataque');
    expect(ataqueLejos?.acciones[0]?.blancos).toEqual([]);
    expect(ataqueLejos?.puede).toBe(false);
    expect(ataqueLejos?.acciones[0]?.motivo).toBe(
      'Nadie a tu alcance. El más cercano, Lobo, está a 9 casillas.',
    );
    expect(blancosDeAtaque('melee', 'p1', view.scene.adversaries, view)).toEqual([]);
    expect(blancosDeAdversarios('melee', 'p1', view.scene.adversaries, view)).toEqual([]);
    expect(motivoSinAlcance(view, 'p1')).toBe(
      'Nadie a tu alcance. El más cercano, Lobo, está a 9 casillas.',
    );
    expect(alcance(view, 'p1', 'melee', false)).toEqual([]);

    // A tres casillas el ataque cuerpo a cuerpo llega caminando y avisa que se acerca.
    board.tokens.find((token) => token.id === adv.id)!.x = 4;
    board.from[adv.id] = { x: 4, y: 5 };
    refreshBoard(g);
    const cerca = vistaDe(g);
    const ataqueCerca = opcionesDeMano({ ...datos, view: cerca }).find(
      (entrada) => entrada.tipo === 'ataque',
    );
    expect(ataqueCerca?.acciones[0]?.blancos).toEqual([adv.id]);
    expect(ataqueCerca?.acciones[0]?.teAcercas).toBe(true);
    expect(ataqueCerca?.puede).toBe(true);
    expect(blancosDeAtaque('melee', 'p1', cerca.scene.adversaries, cerca)).toEqual([adv.id]);
    expect(necesitaAcercarse(cerca, 'p1', adv.id, 'melee', false)).toBe(true);

    // Pegado ya no necesita acercarse.
    board.tokens.find((token) => token.id === adv.id)!.x = 2;
    board.from[adv.id] = { x: 2, y: 5 };
    refreshBoard(g);
    const pegado = vistaDe(g);
    const cuerpo = opcionesDeMano({ ...datos, view: pegado }).find(
      (entrada) => entrada.tipo === 'ataque',
    );
    expect(cuerpo?.acciones[0]?.teAcercas).toBe(false);
    expect(necesitaAcercarse(pegado, 'p1', adv.id, 'melee', false)).toBe(false);

    // Cobertura desde la casilla a la que llevaría el ataque.
    const muro = board.terrain.split('');
    muro[5 * board.width + 3] = '|';
    board.terrain = muro.join('');
    board.tokens.find((token) => token.id === adv.id)!.x = 4;
    board.from[adv.id] = { x: 4, y: 5 };
    refreshBoard(g);
    const conCobertura = vistaDe(g);
    expect(coberturaDeAtaque(conCobertura, 'p1', adv.id, 'close', false)).toBe(true);
    expect(coberturaDeAtaque(vistaDe(g), 'p1', adv.id, 'melee', false)).toBe(false);
  });

  test('la casilla marcada se envía una sola vez y se quita al limpiarla', () => {
    const primera = marcarCasilla({ x: 5, y: 7 }, 'Corro hasta ahí');
    expect(leerIntencion()).toMatchObject({
      id: primera.id,
      square: { x: 5, y: 7 },
      texto: 'Corro hasta ahí',
    });
    quitarCasilla();
    expect(leerIntencion()).toBeNull();
    marcarCasilla({ x: 2, y: 3 });
    expect(leerIntencion()?.square).toEqual({ x: 2, y: 3 });
    quitarCasilla();
    expect(leerIntencion()).toBeNull();
  });
});

describe('centro inicial de la cámara', () => {
  const tablero = { width: 16, height: 12 };

  test('en una esquina no enseña más de una casilla fuera del mapa', () => {
    const marco = { width: 400, height: 300 };
    const casilla = 40;
    expect(
      centroInicial({ marco, tablero, casilla, ficha: { x: 0, y: 0 } }),
    ).toEqual({ x: 40, y: 40 });
    expect(
      centroInicial({ marco, tablero, casilla, ficha: { x: 15, y: 11 } }),
    ).toEqual({ x: -280, y: -220 });
  });

  test('en el centro centra la ficha', () => {
    const marco = { width: 400, height: 300 };
    const casilla = 40;
    const centro = centroInicial({ marco, tablero, casilla, ficha: { x: 8, y: 6 } });
    expect(centro).toEqual({ x: -140, y: -110 });
    expect(centro.x + (8 + 0.5) * casilla).toBe(marco.width / 2);
    expect(centro.y + (6 + 0.5) * casilla).toBe(marco.height / 2);
  });

  test('si el mapa cabe en un eje, centra el mapa en ese eje', () => {
    const marco = { width: 500, height: 400 };
    expect(
      centroInicial({
        marco,
        tablero: { width: 4, height: 3 },
        casilla: 40,
        ficha: { x: 0, y: 0 },
      }),
    ).toEqual({ x: 170, y: 140 });
    expect(
      centroInicial({
        marco: { width: 500, height: 300 },
        tablero: { width: 16, height: 4 },
        casilla: 40,
        ficha: { x: 15, y: 3 },
      }),
    ).toEqual({ x: -180, y: 70 });
  });
});

// Mantener los tipos de las vistas usados por los ayudantes.
export type _VistaTablero = CampaignView;
export type _Adversario = AdversaryView;
export type _Indice = ContentIndex;
export type _Hoja = Sheet;
