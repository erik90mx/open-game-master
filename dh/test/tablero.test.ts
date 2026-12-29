import { describe, expect, test } from 'vitest';
import { fnv1a, generateBattleMap } from '@/lib/battlemap/generate';
import { findPath } from '@/lib/battlemap/movement';
import { blocksMove, tileAt, tileIndex } from '@/lib/battlemap/types';
import type {
  AdversaryInstance,
  Board,
  BoardToken,
  CampaignView,
  Range,
  Square,
} from '../src/shared/types.ts';
import {
  SQUARES,
  addEnemies,
  covered,
  createBoard,
  freeSquare,
  gap,
  healTokens,
  inSight,
  rangeOfGap,
  spotInBand,
  spotToHit,
  stepTowards,
  syncDistances,
  themeFor,
  themeIn,
  walkable,
} from '../src/engine/board.ts';
import { openBoard, placeToHit, refreshBoard } from '../src/engine/table-board.ts';
import { distanceTo } from '../src/engine/reach.ts';
import { activate, endCombat, groupAttack, move, newScene, startCombat } from '../src/engine/gm-moves.ts';
import { attack, resolveRoll } from '../src/engine/roll-flow.ts';
import { useAction, approachOnMeleeRoll } from '../src/engine/actions.ts';
import { RuleError } from '../src/engine/error.ts';
import { findAdversary, rangeName } from '../src/engine/game.ts';
import { leave } from '../src/engine/leave.ts';
import { viewOf } from '../src/engine/view.ts';
import { saySchema } from '../src/shared/api.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
  makeTestApp,
} from './servidor-fixture.ts';
import { runTool } from '../src/gm/tools.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function flatBoard(width = 16, height = 12): Board {
  const rows: string[] = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(
      y === 0 || y === height - 1
        ? '#'.repeat(width)
        : `#${'.'.repeat(width - 2)}#`,
    );
  }
  return {
    id: 't-flat',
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

function put(board: Board, id: string, kind: BoardToken['kind'], x: number, y: number): void {
  const existing = board.tokens.find((token) => token.id === id);
  if (existing) {
    existing.x = x;
    existing.y = y;
  } else {
    board.tokens.push({ id, kind, x, y });
  }
  board.from[id] = { x, y };
}

function setFlatBoard(
  g: ReturnType<typeof makePartidaGame>,
  positions: Record<string, Square>,
): Board {
  const board = flatBoard(16, 12);
  for (const pc of g.pcs.values()) {
    const square = positions[pc.id] ?? { x: 2, y: 2 };
    put(board, pc.id, 'pc', square.x, square.y);
  }
  for (const adversary of g.c.scene.adversaries) {
    const square = positions[adversary.id] ?? { x: 10, y: 5 };
    put(board, adversary.id, 'enemy', square.x, square.y);
  }
  g.c.scene.board = board;
  refreshBoard(g);
  return board;
}

function squareOfToken(board: Board, id: string): Square {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token) throw new Error(`Falta la ficha ${id}`);
  return { x: token.x, y: token.y };
}

function adversary(id: string, range: Range): AdversaryInstance {
  return {
    id,
    defId: 'bandit',
    name: id,
    hp: 5,
    hpMax: 5,
    stress: 2,
    stressMax: 2,
    difficulty: 12,
    range,
    engaged: [],
    conditions: [],
    effects: [],
    used: {},
    tokens: {},
    defeated: false,
    known: false,
    fate: null,
    portrait: null,
  };
}

describe('distancias, tema y tablero puro', () => {
  test('SQUARES, gap y rangeOfGap siguen las distancias definidas', () => {
    expect(SQUARES).toEqual({ melee: 1, veryClose: 3, close: 6, far: 12, veryFar: Infinity });
    expect(gap({ x: 1, y: 1 }, { x: 4, y: 3 })).toBe(3);
    expect(rangeOfGap(1)).toBe('melee');
    expect(rangeOfGap(2)).toBe('veryClose');
    expect(rangeOfGap(3)).toBe('veryClose');
    expect(rangeOfGap(4)).toBe('close');
    expect(rangeOfGap(6)).toBe('close');
    expect(rangeOfGap(7)).toBe('far');
    expect(rangeOfGap(12)).toBe('far');
    expect(rangeOfGap(13)).toBe('veryFar');
  });

  test('themeFor entiende sinónimos sin acentos y gana el primer texto', () => {
    expect(themeFor(['una gruta profunda'])).toBe('cave');
    expect(themeFor(['El bosque de los sauces'])).toBe('forest');
    expect(themeFor(['ciénaga'])).toBe('swamp');
    expect(themeFor(['junto al río'])).toBe('riverside');
    expect(themeFor(['la taberna del puerto'])).toBe('riverside');
    expect(themeFor(['salón del castillo'])).toBe('interior');
    expect(themeFor(['bosque', 'cueva'])).toBe('forest');
    expect(themeFor(['nada', 'cueva', 'bosque'])).toBe('cave');
    expect(themeFor(['un lugar cualquiera'])).toBe('field');
    expect(themeIn('bosque')).toBe('forest');
    expect(themeIn('forest')).toBe('forest');
    expect(themeIn('cave')).toBe('cave');
    expect(themeIn('swamp')).toBe('swamp');
    expect(themeIn('riverside')).toBe('riverside');
    expect(themeIn('interior')).toBe('interior');
    expect(themeIn('field')).toBe('field');
    expect(themeIn('campo')).toBe('field');
    expect(themeIn('pradera')).toBe('field');
    expect(themeIn('llanura')).toBe('field');
    expect(themeIn('descampado')).toBe('field');
    expect(themeIn('palabras sin tema')).toBeNull();
  });

  test('createBoard es determinista, usa mulberry32 y respeta tamaño, bandas y conexión', () => {
    const seed = 'semilla-fija';
    const enemies = [
      { id: 'e-melee', range: 'melee' as const },
      { id: 'e-close', range: 'close' as const },
      { id: 'e-far', range: 'far' as const },
      { id: 'e-vfar', range: 'veryFar' as const },
    ];
    const a = createBoard({ seedText: seed, theme: 'forest', pcs: ['p1', 'p2', 'p3'], enemies });
    const b = createBoard({ seedText: seed, theme: 'forest', pcs: ['p1', 'p2', 'p3'], enemies });
    expect(a).toEqual(b);
    expect(a.id).toBe(`t-${fnv1a(seed).toString(36)}`);
    expect(a.width).toBe(24);
    expect(a.height).toBe(16);
    expect(a.theme).toBe('forest');
    expect(a.terrain).toHaveLength(a.width * a.height);
    expect(Object.keys(a.from).sort()).toEqual(['e-close', 'e-far', 'e-melee', 'e-vfar', 'p1', 'p2', 'p3'].sort());
    for (const token of a.tokens) {
      expect(a.from[token.id]).toEqual({ x: token.x, y: token.y });
      expect(blocksMove(tileAt(a.terrain, a.width, token.x, token.y))).toBe(false);
    }
    const p1 = squareOfToken(a, 'p1');
    for (const id of ['p2', 'p3']) {
      expect(gap(p1, squareOfToken(a, id))).toBeLessThanOrEqual(2);
    }
    const pcs = ['p1', 'p2', 'p3'].map((id) => squareOfToken(a, id));
    for (const enemy of enemies) {
      const at = squareOfToken(a, enemy.id);
      const nearest = Math.min(...pcs.map((pc) => gap(at, pc)));
      expect(rangeOfGap(nearest)).toBe(enemy.range);
      expect(findPath(a.terrain, a.width, a.height, new Set(), p1, at)).not.toBeNull();
    }
    const reference = generateBattleMap({
      seed: fnv1a(seed),
      width: 24,
      height: 16,
      theme: 'forest',
      pcCount: 1,
      enemyCount: enemies.length,
    });
    expect(a.terrain).toBe(reference.terrain);
    expect(a.lights).toEqual(
      reference.lights.map((light) => ({ x: light.x, y: light.y, radius: light.brightRadius })),
    );

    const small = createBoard({ seedText: 'x', theme: 'field', pcs: ['p'], enemies: [{ id: 'e', range: 'close' }] });
    expect([small.width, small.height]).toEqual([16, 12]);
    const far = createBoard({ seedText: 'x', theme: 'field', pcs: ['p'], enemies: [{ id: 'e', range: 'far' }] });
    expect([far.width, far.height]).toEqual([20, 14]);
    const veryFar = createBoard({ seedText: 'x', theme: 'field', pcs: ['p'], enemies: [{ id: 'e', range: 'veryFar' }] });
    expect([veryFar.width, veryFar.height]).toEqual([24, 16]);
  });

  test('addEnemies añade en banda y healTokens completa y limpia fichas', () => {
    const board = createBoard({
      seedText: 'add',
      theme: 'field',
      pcs: ['p1', 'p2'],
      enemies: [{ id: 'e1', range: 'close' }],
    });
    addEnemies(board, [{ id: 'e2', range: 'far' }]);
    expect(board.tokens.some((token) => token.id === 'e2')).toBe(true);
    expect(board.from.e2).toEqual(squareOfToken(board, 'e2'));
    const pcs = ['p1', 'p2'].map((id) => squareOfToken(board, id));
    expect(rangeOfGap(Math.min(...pcs.map((pc) => gap(squareOfToken(board, 'e2'), pc))))).toBe('far');

    board.tokens = board.tokens.filter((token) => token.id !== 'p2' && token.id !== 'e2');
    board.tokens.push({ id: 'viejo', kind: 'enemy', x: 1, y: 1 });
    board.from.viejo = { x: 1, y: 1 };
    delete board.from.p2;
    healTokens(board, ['p1', 'p2', 'p3'], ['e1', 'e2']);
    const ids = board.tokens.map((token) => token.id).sort();
    expect(ids).toEqual(['e1', 'e2', 'p1', 'p2', 'p3']);
    expect(board.from.viejo).toBeUndefined();
    expect(board.from.p2).toEqual(squareOfToken(board, 'p2'));
    for (const id of ['p2', 'p3', 'e2']) {
      const sq = squareOfToken(board, id);
      expect(board.tokens.filter((token) => token.x === sq.x && token.y === sq.y)).toHaveLength(1);
    }
  });

  test('inSight y covered usan la vista y la cobertura del motor', () => {
    const board = flatBoard(10, 8);
    put(board, 'a', 'pc', 2, 3);
    put(board, 'b', 'enemy', 5, 3);
    const tiles = board.terrain.split('');
    tiles[tileIndex(board.width, 3, 3)] = '#';
    board.terrain = tiles.join('');
    expect(inSight(board, 'a', 'b')).toBe(false);
    expect(covered(board, 'a', 'b')).toBe(true);

    // A una casilla siempre hay visión, aunque la casilla sea muro.
    put(board, 'c', 'enemy', 3, 3);
    expect(gap(squareOfToken(board, 'a'), squareOfToken(board, 'c'))).toBe(1);
    expect(inSight(board, 'a', 'c')).toBe(true);

    // Un muro bajo no tapa la vista pero da cobertura al blanco.
    const low = flatBoard(10, 6);
    put(low, 'ana', 'pc', 2, 3);
    put(low, 'lobo', 'enemy', 5, 3);
    const lowTiles = low.terrain.split('');
    lowTiles[tileIndex(low.width, 4, 3)] = '|';
    low.terrain = lowTiles.join('');
    expect(inSight(low, 'ana', 'lobo')).toBe(true);
    expect(covered(low, 'ana', 'lobo')).toBe(true);
  });

  test('walkable mide desde from, incluye la propia y respeta bloqueadores y fichas', () => {
    const board = flatBoard(10, 3);
    put(board, 'p', 'pc', 1, 1);
    put(board, 'bloquea', 'enemy', 2, 1);
    put(board, 'aliado', 'pc', 4, 1);
    const blocked = walkable(board, 'p', new Set(['bloquea']));
    expect(blocked.get(tileIndex(board.width, 1, 1))).toBe(0);
    expect(blocked.has(tileIndex(board.width, 2, 1))).toBe(false);
    expect(blocked.has(tileIndex(board.width, 3, 1))).toBe(false);

    const board2 = flatBoard(10, 3);
    put(board2, 'p', 'pc', 1, 1);
    put(board2, 'aliado', 'pc', 2, 1);
    const free = walkable(board2, 'p', new Set());
    expect(free.get(tileIndex(board2.width, 1, 1))).toBe(0);
    expect(free.has(tileIndex(board2.width, 2, 1))).toBe(false);
    expect(free.get(tileIndex(board2.width, 3, 1))).toBe(3);
    expect(free.has(tileIndex(board2.width, 8, 1))).toBe(false);
  });

  test('spotToHit busca la casilla mínima y spotInBand prefiere visión', () => {
    const board = flatBoard(12, 10);
    put(board, 'p', 'pc', 2, 2);
    put(board, 'e', 'enemy', 3, 2);
    const blockers = new Set(['e']);
    expect(spotToHit(board, 'p', ['e'], 'melee', { blockers })).toEqual({ x: 2, y: 2 });
    expect(spotToHit(board, 'p', ['e'], 'melee', { blockers, still: false })).toEqual({ x: 2, y: 2 });
    put(board, 'p', 'pc', 1, 2);
    board.from.p = { x: 1, y: 2 };
    put(board, 'e', 'enemy', 5, 2);
    expect(spotToHit(board, 'p', ['e'], 'melee', { blockers, still: true })).toBeNull();
    const spot = spotToHit(board, 'p', ['e'], 'melee', { blockers });
    expect(spot).not.toBeNull();
    expect(gap(spot!, squareOfToken(board, 'e'))).toBeLessThanOrEqual(1);
    expect(spot!.x).toBeGreaterThanOrEqual(1);

    const bandBoard = flatBoard(16, 10);
    put(bandBoard, 'p', 'pc', 1, 5);
    put(bandBoard, 'e', 'enemy', 10, 5);
    const band = spotInBand(bandBoard, 'p', ['e'], 'close', new Set(['e']));
    expect(band).not.toBeNull();
    const dist = gap(band!, squareOfToken(bandBoard, 'e'));
    expect(dist).toBeGreaterThanOrEqual(4);
    expect(dist).toBeLessThanOrEqual(6);
    expect(freeSquare(bandBoard, band!, 'p')).toBe(true);
  });

  test('stepTowards elige la casilla de walkable más cercana a la meta y null si no mejora', () => {
    const board = flatBoard(12, 8);
    put(board, 'p', 'pc', 1, 5);
    const blockers = new Set<string>();
    const step = stepTowards(board, 'p', [{ x: 9, y: 5 }], blockers);
    expect(step).not.toBeNull();
    expect(gap(step!, { x: 9, y: 5 })).toBe(2);
    expect(walkable(board, 'p', blockers).get(tileIndex(board.width, step!.x, step!.y))).toBe(6);
    put(board, 'p', 'pc', 7, 5);
    board.from.p = { x: 7, y: 5 };
    expect(stepTowards(board, 'p', [{ x: 1, y: 5 }], blockers)).toEqual({ x: 1, y: 5 });
    put(board, 'p', 'pc', 1, 5);
    board.from.p = { x: 1, y: 5 };
    expect(stepTowards(board, 'p', [{ x: 1, y: 5 }], blockers)).toBeNull();
  });

  test('syncDistances deriva ranges, range y engaged; distanceTo prioriza ranges y engaged', () => {
    const board = flatBoard(12, 10);
    put(board, 'p1', 'pc', 2, 5);
    put(board, 'p2', 'pc', 5, 5);
    put(board, 'e', 'enemy', 8, 5);
    const adv = adversary('e', 'close');
    syncDistances(board, [adv], ['p1', 'p2']);
    expect(adv.ranges).toEqual({ p1: 'close', p2: 'veryClose' });
    expect(adv.range).toBe('veryClose');
    expect(adv.engaged).toEqual([]);
    expect(distanceTo(adv, 'p1')).toBe('close');
    expect(distanceTo({ ...adv, engaged: ['p1'] }, 'p1')).toBe('melee');

    put(board, 'p2', 'pc', 7, 5);
    syncDistances(board, [adv], ['p1', 'p2']);
    expect(adv.ranges?.p2).toBe('melee');
    expect(adv.engaged).toEqual(['p2']);
    expect(adv.range).toBe('melee');
  });
});

describe('reglas con tablero', () => {
  test('refreshBoard sin tablero no hace nada y openBoard no toca rng ni newId', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    refreshBoard(g);
    expect(g.c.scene.board).toBeUndefined();

    g.c.scene.kind = 'combat';
    g.c.scene.adversaries.push(adversary('e1', 'close'));
    let rngCalls = 0;
    g.rng = { die: (sides) => { rngCalls += 1; return sides; } };
    let idCalls = 0;
    const originalId = g.newId;
    g.newId = () => { idCalls += 1; return originalId(); };
    openBoard(g);
    expect(g.c.scene.board?.tokens.map((token) => token.id).sort()).toEqual(['e1', 'p1']);
    expect(rngCalls).toBe(0);
    expect(idCalls).toBe(0);
  });

  test('placeToHit mueve y da errores claros de distancia y línea de visión', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    startCombat(g, [{ name: 'Bandido' }]);
    const lobo = findAdversary(g, 'Bandido');
    lobo.name = 'Lobo';
    setFlatBoard(g, { p1: { x: 2, y: 5 }, [lobo.id]: { x: 11, y: 5 } });
    expect(() => placeToHit(g, ana, [lobo.id], 'melee', { still: false })).toThrow(
      'Lobo está lejos (a 9 casillas) y con Espada Ana llega a 7 contando su avance. Pide Agilidad para acercarse o usa mover.',
    );

    const board = setFlatBoard(g, { p1: { x: 2, y: 5 }, [lobo.id]: { x: 10, y: 5 } });
    const tiles = board.terrain.split('');
    for (let y = 0; y < board.height; y += 1) tiles[tileIndex(board.width, 6, y)] = '#';
    board.terrain = tiles.join('');
    board.from.p1 = { x: 2, y: 5 };
    expect(() => placeToHit(g, ana, [lobo.id], 'melee', { still: false })).toThrow(
      'Ana no tiene línea de visión hacia Lobo.',
    );

    const board2 = setFlatBoard(g, { p1: { x: 2, y: 5 }, [lobo.id]: { x: 8, y: 5 } });
    const spot = placeToHit(g, ana, [lobo.id], 'melee', { still: false });
    expect(spot).not.toBeNull();
    expect(gap(spot!, squareOfToken(board2, lobo.id))).toBeLessThanOrEqual(1);
    expect(squareOfToken(board2, 'p1')).toEqual(spot);
  });

  test('startCombat abre tablero, refuerza con addEnemies y crea tablero en combate viejo', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }], 'Bosque', 'cave');
    const board = g.c.scene.board!;
    expect(board.theme).toBe('cave');
    expect(board.tokens).toHaveLength(2);
    const id = board.id;
    startCombat(g, [{ name: 'Bandido', count: 1 }]);
    expect(g.c.scene.board?.id).toBe(id);
    expect(g.c.scene.board?.tokens).toHaveLength(3);
    expect(g.c.scene.adversaries.every((entry) => entry.ranges?.p1)).toBe(true);

    const g2 = makePartidaGame([makePc('p2', 'Lyra')]);
    g2.c.scene.kind = 'combat';
    g2.c.scene.adversaries = [adversary('viejo', 'far')];
    g2.c.scene.board = null;
    startCombat(g2, [{ name: 'Rata gigante' }]);
    const board2 = g2.c.scene.board as Board | null;
    expect(board2?.tokens.map((token) => token.id)).toEqual(
      expect.arrayContaining(['p2', 'viejo', g2.c.scene.adversaries[1]!.id]),
    );
    const old = g2.c.scene.adversaries.find((entry) => entry.id === 'viejo')!;
    expect(old.range).toBe('far');

    const g3 = makePartidaGame([makePc('p3', 'Talia')]);
    g3.c.scene.place = 'Una cueva honda';
    startCombat(g3, [{ name: 'Bandido' }]);
    expect(g3.c.scene.board?.theme).toBe('cave');
  });

  test('activate avanza hasta pegar, valida antes de gastar y cuenta Apresado', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [10, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    setFlatBoard(g, { p1: { x: 2, y: 5 }, [adv.id]: { x: 6, y: 5 } });
    g.c.turn.freeMoves = 1;
    activate(g, adv.id, { mode: 'attack', targets: [kael.id] });
    const board = g.c.scene.board!;
    expect(gap(squareOfToken(board, adv.id), squareOfToken(board, kael.id))).toBe(1);
    expect(board.from[adv.id]).toEqual(squareOfToken(board, adv.id));
    expect(adv.engaged).toEqual([kael.id]);
    expect(g.c.turn.freeMoves).toBe(0);

    const g2 = makePartidaGame([kael], [10, 3], 3);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    setFlatBoard(g2, { p1: { x: 2, y: 5 }, [adv2.id]: { x: 6, y: 5 } });
    adv2.conditions.push({ id: 'restrained', name: 'Apresado', until: '', from: '', scene: false });
    g2.c.turn.freeMoves = 1;
    expect(() => activate(g2, adv2.id, { mode: 'attack', targets: [kael.id] })).toThrow(RuleError);
    expect(squareOfToken(g2.c.scene.board!, adv2.id)).toEqual({ x: 6, y: 5 });
    expect(g2.c.turn.freeMoves).toBe(1);
    expect(g2.c.fear).toBe(3);

    const beto = makePc('p2', 'Beto');
    const g3 = makePartidaGame([kael, beto], [10, 3], 3);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    setFlatBoard(g3, { p1: { x: 1, y: 5 }, p2: { x: 6, y: 5 }, [adv3.id]: { x: 12, y: 5 } });
    g3.c.turn.freeMoves = 1;
    expect(() => activate(g3, adv3.id, { mode: 'attack', targets: [kael.id] })).toThrow(/11 casillas/);
    try {
      activate(g3, adv3.id, { mode: 'attack', targets: [kael.id] });
    } catch (error) {
      expect((error as Error).message).toContain('Beto');
    }
    expect(squareOfToken(g3.c.scene.board!, adv3.id)).toEqual({ x: 12, y: 5 });
    expect(g3.c.turn.freeMoves).toBe(1);
    expect(g3.c.turn.activated).not.toContain(adv3.id);
    expect(g3.c.turn.pending).toBeNull();
  });

  test('activate sin nadie alcanzable termina pidiendo acercarlo con mover', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [10, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    setFlatBoard(g, { p1: { x: 1, y: 5 }, [adv.id]: { x: 14, y: 5 } });
    g.c.turn.freeMoves = 1;
    let message = '';
    try {
      activate(g, adv.id, { mode: 'attack', targets: [kael.id] });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message.endsWith('Acércalo con mover: gasta su foco.')).toBe(true);
    expect(g.c.turn.freeMoves).toBe(1);
    expect(g.c.fear).toBe(3);
    expect(squareOfToken(g.c.scene.board!, adv.id)).toEqual({ x: 14, y: 5 });
  });

  test('activate con rasgo avanza lo que puede, nunca bloquea, y apunta Cobertura en la guía', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [10, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const def = g.ix.adversary('bandit')!;
    const rangeFeature = def.features.find((feature) => feature.id === 'bandit-low')!;
    rangeFeature.actions[0]!.range = 'melee';
    setFlatBoard(g, { p1: { x: 2, y: 5 }, [adv.id]: { x: 7, y: 5 } });
    activate(g, adv.id, { mode: 'feature', feature: 'Golpe bajo', targets: [kael.id] });
    expect(gap(squareOfToken(g.c.scene.board!, adv.id), squareOfToken(g.c.scene.board!, kael.id))).toBe(1);
    expect(g.c.scene.board!.from[adv.id]).toEqual(squareOfToken(g.c.scene.board!, adv.id));

    // Muy lejos: no bloquea el rasgo, simplemente no avanza.
    const g2 = makePartidaGame([kael], [10, 3], 3);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    const def2 = g2.ix.adversary('bandit')!;
    const feature2 = def2.features.find((feature) => feature.id === 'bandit-low')!;
    feature2.actions[0]!.range = 'melee';
    setFlatBoard(g2, { p1: { x: 1, y: 5 }, [adv2.id]: { x: 14, y: 5 } });
    expect(() =>
      activate(g2, adv2.id, { mode: 'feature', feature: 'Golpe bajo', targets: [kael.id] }),
    ).not.toThrow();
    const advanced = squareOfToken(g2.c.scene.board!, adv2.id);
    expect(advanced.x).toBeLessThan(14);
    expect(gap(advanced, squareOfToken(g2.c.scene.board!, kael.id))).toBeLessThan(13);
    expect(g2.c.scene.board!.from[adv2.id]).toEqual(advanced);

    const g3 = makePartidaGame([kael], [10, 3], 3);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    g3.ix.adversary('bandit')!.attack.range = 'far';
    const board3 = setFlatBoard(g3, { p1: { x: 2, y: 5 }, [adv3.id]: { x: 9, y: 5 } });
    const tiles = board3.terrain.split('');
    tiles[tileIndex(board3.width, 3, 5)] = '|';
    board3.terrain = tiles.join('');
    const result = activate(g3, adv3.id, { mode: 'attack', targets: [kael.id] });
    expect(result.guide).toContain('Cobertura');
    expect(g3.c.scene.board!.from[adv3.id]).toEqual(squareOfToken(board3, adv3.id));
  });

  test('groupAttack avanza a los esbirros, no los pisa y actualiza from', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [12, 2, 3, 4, 12, 2, 3, 4]);
    startCombat(g, [{ name: 'Rata gigante', count: 2 }]);
    const rats = g.c.scene.adversaries;
    const positions: Record<string, Square> = { p1: { x: 2, y: 5 } };
    positions[rats[0]!.id] = { x: 8, y: 3 };
    positions[rats[1]!.id] = { x: 8, y: 7 };
    const board = setFlatBoard(g, positions);
    groupAttack(g, rats.map((rat) => rat.id), kael.id);
    const r1 = squareOfToken(board, rats[0]!.id);
    const r2 = squareOfToken(board, rats[1]!.id);
    expect(gap(r1, squareOfToken(board, kael.id))).toBe(1);
    expect(gap(r2, squareOfToken(board, kael.id))).toBe(1);
    expect(r1).not.toEqual(r2);
    expect(board.from[rats[0]!.id]).toEqual(r1);
    expect(board.from[rats[1]!.id]).toEqual(r2);
    expect(g.c.turn.activated).toEqual(expect.arrayContaining(rats.map((rat) => rat.id)));
  });

  test('groupAttack deja fuera a los esbirros que no llegan y solo cobra si todos tienen cobertura', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [20, 4, 4, 4, 4], 2);
    startCombat(g, [{ name: 'Rata gigante', count: 2 }]);
    const rats = g.c.scene.adversaries;
    const board = setFlatBoard(g, {
      p1: { x: 1, y: 5 },
      [rats[0]!.id]: { x: 7, y: 5 },
      [rats[1]!.id]: { x: 14, y: 5 },
    });
    const result = groupAttack(g, rats.map((rat) => rat.id), kael.id);
    const near = squareOfToken(board, rats[0]!.id);
    const far = squareOfToken(board, rats[1]!.id);
    expect(gap(near, squareOfToken(board, kael.id))).toBe(1);
    expect(far).toEqual({ x: 14, y: 5 });
    expect(g.c.turn.activated).toContain(rats[0]!.id);
    expect(g.c.turn.activated).not.toContain(rats[1]!.id);
    expect(board.from[rats[0]!.id]).toEqual(near);
    expect(board.from[rats[1]!.id]).toEqual({ x: 14, y: 5 });
    expect(result.guide).toContain(rats[1]!.name);
    const roll = [...g.out].reverse().find((draft) => draft.kind === 'roll');
    expect((roll?.data as { damage?: { dice?: unknown[] } } | null)?.damage?.dice).toHaveLength(1);

    const none = makePartidaGame([kael], [20, 4], 2);
    startCombat(none, [{ name: 'Rata gigante', count: 2 }]);
    const ratsNone = none.c.scene.adversaries;
    const boardNone = setFlatBoard(none, {
      p1: { x: 1, y: 5 },
      [ratsNone[0]!.id]: { x: 13, y: 5 },
      [ratsNone[1]!.id]: { x: 14, y: 5 },
    });
    none.c.turn.freeMoves = 1;
    expect(() => groupAttack(none, ratsNone.map((rat) => rat.id), kael.id)).toThrow(RuleError);
    expect(none.c.turn.freeMoves).toBe(1);
    expect(none.c.fear).toBe(2);
    expect(none.c.turn.activated).toEqual([]);
    expect(squareOfToken(boardNone, ratsNone[0]!.id)).toEqual({ x: 13, y: 5 });
    expect(squareOfToken(boardNone, ratsNone[1]!.id)).toEqual({ x: 14, y: 5 });

    const all = makePartidaGame([kael], [1, 1, 1, 1], 2);
    startCombat(all, [{ name: 'Rata gigante', count: 2 }]);
    all.ix.adversary('rat')!.attack.range = 'far';
    const ratsAll = all.c.scene.adversaries;
    const boardAll = setFlatBoard(all, {
      p1: { x: 8, y: 5 },
      [ratsAll[0]!.id]: { x: 1, y: 5 },
      [ratsAll[1]!.id]: { x: 2, y: 4 },
    });
    const tiles = boardAll.terrain.split('');
    tiles[tileIndex(boardAll.width, 7, 5)] = '|';
    boardAll.terrain = tiles.join('');
    const coveredResult = groupAttack(all, ratsAll.map((rat) => rat.id), kael.id);
    expect(coveredResult.guide).toContain('Cobertura');
    const coveredRoll = [...all.out].reverse().find((draft) => draft.kind === 'roll');
    expect((coveredRoll?.data as { dice?: unknown[] } | null)?.dice).toHaveLength(2);

    const some = makePartidaGame([kael], [1, 1, 1, 1], 2);
    startCombat(some, [{ name: 'Rata gigante', count: 2 }]);
    some.ix.adversary('rat')!.attack.range = 'far';
    const ratsSome = some.c.scene.adversaries;
    const boardSome = setFlatBoard(some, {
      p1: { x: 8, y: 5 },
      [ratsSome[0]!.id]: { x: 1, y: 5 },
      [ratsSome[1]!.id]: { x: 12, y: 5 },
    });
    const someTiles = boardSome.terrain.split('');
    someTiles[tileIndex(boardSome.width, 7, 5)] = '|';
    boardSome.terrain = someTiles.join('');
    const openResult = groupAttack(some, ratsSome.map((rat) => rat.id), kael.id);
    expect(openResult.guide).not.toContain('Cobertura');
    const openRoll = [...some.out].reverse().find((draft) => draft.kind === 'roll');
    expect((openRoll?.data as { dice?: unknown[] } | null)?.dice).toHaveLength(1);
  });

  test('move recoloca con tablero, mide desde el rival, acepta square y activa si salta >6', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    setFlatBoard(g, { p1: { x: 1, y: 5 }, [adv.id]: { x: 14, y: 5 } });
    move(g, adv.id, 'close', ['Kael']);
    const board = g.c.scene.board!;
    const moved = squareOfToken(board, adv.id);
    const dist = gap(moved, squareOfToken(board, kael.id));
    expect(dist).toBeGreaterThanOrEqual(4);
    expect(dist).toBeLessThanOrEqual(6);
    expect(adv.range).toBe('close');
    expect(adv.engaged).toEqual([]);
    expect(g.c.turn.activated).toContain(adv.id);
    expect(board.from[adv.id]).toEqual(moved);

    const g2 = makePartidaGame([kael]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    const board2 = setFlatBoard(g2, { p1: { x: 1, y: 5 }, [adv2.id]: { x: 14, y: 5 } });
    move(g2, adv2.id, null, undefined, { x: 5, y: 8 });
    expect(squareOfToken(board2, adv2.id)).toEqual({ x: 5, y: 8 });
    expect(board2.from[adv2.id]).toEqual({ x: 5, y: 8 });
    expect(g2.c.turn.activated).toContain(adv2.id);
    expect(() => move(g2, adv2.id, null, undefined, { x: 1, y: 5 })).toThrow(RuleError);
    expect(() => move(g2, adv2.id, null, undefined, { x: 0, y: 0 })).toThrow(RuleError);

    // Personaje medido desde el rival más cercano y actualizado si salta >6.
    const g3 = makePartidaGame([kael]);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    const board3 = setFlatBoard(g3, { p1: { x: 1, y: 5 }, [adv3.id]: { x: 14, y: 5 } });
    move(g3, kael.id, 'close');
    const pcAt = squareOfToken(board3, kael.id);
    expect(gap(pcAt, squareOfToken(board3, adv3.id))).toBeGreaterThanOrEqual(4);
    expect(gap(pcAt, squareOfToken(board3, adv3.id))).toBeLessThanOrEqual(6);
    expect(board3.from[kael.id]).toEqual(pcAt);
  });

  test('move con tablero: personaje fija from siempre y square sin rival usa la casilla', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana]);
    g.c.scene.kind = 'combat';
    g.c.scene.adversaries = [];
    openBoard(g, 'field');
    const board = setFlatBoard(g, { p1: { x: 2, y: 5 } });
    move(g, ana.id, null, undefined, { x: 3, y: 5 });
    expect(squareOfToken(board, ana.id)).toEqual({ x: 3, y: 5 });
    expect(board.from[ana.id]).toEqual({ x: 3, y: 5 });
    move(g, ana.id, null, undefined, { x: 12, y: 4 });
    expect(squareOfToken(board, ana.id)).toEqual({ x: 12, y: 4 });
    expect(board.from[ana.id]).toEqual({ x: 12, y: 4 });
    expect(ana).toBeTruthy();
  });

  test('move adversario >6 gasta foco o avanza parcial sin gastar, con texto real', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana], [], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const lobo = findAdversary(g, 'Bandido');
    lobo.name = 'Lobo';
    const board = setFlatBoard(g, { p1: { x: 2, y: 5 }, [lobo.id]: { x: 14, y: 5 } });
    g.c.turn.freeMoves = 1;
    const moved = move(g, lobo.id, null, undefined, { x: 7, y: 5 });
    expect(squareOfToken(board, lobo.id)).toEqual({ x: 7, y: 5 });
    expect(board.from[lobo.id]).toEqual({ x: 7, y: 5 });
    expect(g.c.turn.freeMoves).toBe(0);
    expect(g.c.fear).toBe(3);
    expect(g.c.turn.activated).toContain(lobo.id);
    expect(moved.lines).toContain('Lobo queda cerca de Ana (a 5 casillas)');

    const noFocus = makePartidaGame([ana], [], 0);
    startCombat(noFocus, [{ name: 'Bandido' }]);
    const lobo2 = findAdversary(noFocus, 'Bandido');
    lobo2.name = 'Lobo';
    const board2 = setFlatBoard(noFocus, { p1: { x: 2, y: 5 }, [lobo2.id]: { x: 14, y: 5 } });
    const partial = move(noFocus, lobo2.id, null, undefined, { x: 7, y: 5 });
    const at2 = squareOfToken(board2, lobo2.id);
    expect(at2).not.toEqual({ x: 7, y: 5 });
    expect(gap({ x: 14, y: 5 }, at2)).toBeLessThanOrEqual(6);
    expect(board2.from[lobo2.id]).toEqual({ x: 14, y: 5 });
    expect(noFocus.c.turn.activated).not.toContain(lobo2.id);
    expect(noFocus.c.fear).toBe(0);
    expect(partial.guide).toContain('No hay foco');
    const dist2 = gap(at2, squareOfToken(board2, ana.id));
    expect(partial.lines).toContain(
      `Lobo queda ${rangeName(rangeOfGap(dist2))} de Ana (a ${dist2} casillas)`,
    );

    const spent = makePartidaGame([ana], [], 2);
    startCombat(spent, [{ name: 'Bandido' }]);
    const lobo3 = findAdversary(spent, 'Bandido');
    lobo3.name = 'Lobo';
    const board3 = setFlatBoard(spent, { p1: { x: 2, y: 5 }, [lobo3.id]: { x: 14, y: 5 } });
    spent.c.turn.activated.push(lobo3.id);
    spent.c.turn.freeMoves = 2;
    const already = move(spent, lobo3.id, null, undefined, { x: 7, y: 5 });
    const at3 = squareOfToken(board3, lobo3.id);
    expect(at3).not.toEqual({ x: 7, y: 5 });
    expect(gap({ x: 14, y: 5 }, at3)).toBeLessThanOrEqual(6);
    expect(spent.c.turn.activated.filter((id) => id === lobo3.id)).toHaveLength(1);
    expect(spent.c.turn.freeMoves).toBe(2);
    expect(spent.c.fear).toBe(2);
    expect(already.guide).toContain('Ya se activó');
    expect(board3.from[lobo3.id]).toEqual({ x: 14, y: 5 });
  });

  test('attack valida siempre con tablero, añade Cobertura y resolveRoll fija from', () => {
    const ana = makePc('p1', 'Ana');
    const g = makePartidaGame([ana], [1, 2, 1, 2, 1, 2]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    g.ix.weapon('sword')!.range = 'far';
    const board = setFlatBoard(g, { p1: { x: 2, y: 5 }, [adv.id]: { x: 9, y: 5 } });
    const tiles = board.terrain.split('');
    tiles[tileIndex(board.width, 8, 5)] = '|';
    board.terrain = tiles.join('');
    attack(g, ana.id, 'sword', [adv.id]);
    expect(g.c.turn.pending?.type).toBe('roll');
    if (g.c.turn.pending?.type === 'roll') {
      expect(g.c.turn.pending.dis).toContain('Cobertura');
    }
    resolveRoll(g, ana.id, {});
    expect(board.from[ana.id]).toEqual(squareOfToken(board, ana.id));

    // El DJ no se salta la validación del tablero.
    const g2 = makePartidaGame([ana], [1, 2]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    setFlatBoard(g2, { p1: { x: 2, y: 5 }, [adv2.id]: { x: 12, y: 5 } });
    expect(() => attack(g2, ana.id, 'sword', [adv2.id])).toThrow(/llega a 7/);
    expect(g2.c.turn.pending).toBeNull();
  });

  test('useAction con range mueve y apunta a adversarios; approachOnMeleeRoll no hace nada; from queda al resolver', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 2]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const action = g.ix.card('slash')!.feature.actions[0]!;
    action.range = 'melee';
    const board = setFlatBoard(g, { p1: { x: 2, y: 5 }, [adv.id]: { x: 9, y: 5 } });
    useAction(g, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [adv.id] });
    expect(g.c.turn.pending?.type).toBe('roll');
    if (g.c.turn.pending?.type === 'roll') {
      expect(g.c.turn.pending.targets).toEqual([adv.id]);
    }
    expect(gap(squareOfToken(board, kael.id), squareOfToken(board, adv.id))).toBeLessThanOrEqual(1);
    resolveRoll(g, kael.id, {});
    expect(board.from[kael.id]).toEqual(squareOfToken(board, kael.id));

    const lines: string[] = [];
    const before = [...adv.engaged];
    approachOnMeleeRoll(g, kael, [adv.id], lines);
    expect(lines).toEqual([]);
    expect(adv.engaged).toEqual(before);
  });

  test('useAction sin objetivos nombrados no apunta a todos los adversarios', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 2]);
    startCombat(g, [{ name: 'Bandido', count: 2 }]);
    const action = g.ix.card('slash')!.feature.actions[0]!;
    action.range = 'far';
    useAction(g, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, {});
    expect(g.c.turn.pending?.type).toBe('roll');
    if (g.c.turn.pending?.type === 'roll') {
      expect(g.c.turn.pending.targets).toEqual([]);
    }
    expect(g.c.scene.adversaries.every((adversary) => !adversary.defeated)).toBe(true);
  });

  test('endCombat y newScene quitan el tablero; leave quita la ficha; view copia ranges', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const view = viewOf(g.c, g.pcs, g.ix);
    expect(view.scene.adversaries[0]!.ranges).toEqual(adv.ranges);
    expect(view.scene.adversaries[0]!.ranges).not.toBe(adv.ranges);
    expect(view.scene.board?.tokens.length).toBe(2);

    endCombat(g, 'derrotados');
    expect(g.c.scene.board).toBeNull();

    startCombat(g, [{ name: 'Bandido' }]);
    expect(g.c.scene.board).not.toBeNull();
    newScene(g, { title: 'Otra', place: 'Plaza', text: 'Cambia', kind: 'social' });
    expect(g.c.scene.board).toBeNull();

    startCombat(g, [{ name: 'Bandido' }]);
    const board = g.c.scene.board!;
    expect(board.tokens.some((token) => token.id === kael.id)).toBe(true);
    leave(g, kael.id);
    expect(board.tokens.some((token) => token.id === kael.id)).toBe(false);
    expect(board.from[kael.id]).toBeUndefined();
  });
});

describe('DJ y servidor con tablero', () => {
  test('sheetNow y herramientas del DJ: terreno, casilla y distancias', async () => {
    const kael = makePc('p1', 'Kael');
    const beto = makePc('p2', 'Beto');
    const g = makePartidaGame([kael, beto]);
    startCombat(g, [{ name: 'Bandido' }], 'Bosque');
    const adv = findAdversary(g, 'Bandido');
    setFlatBoard(g, {
      p1: { x: 2, y: 5 },
      p2: { x: 6, y: 5 },
      [adv.id]: { x: 7, y: 5 },
    });
    g.c.scene.board!.theme = 'forest';
    const { turnMessage } = await import('../src/gm/context.ts');
    const contentText = turnMessage(g, 'Miro.', '').content;
    expect(contentText).toContain(`Tablero: 16×12 casillas, bosque.`);
    expect(contentText).toMatch(/Kael:.*casilla \(2,5\)/);
    expect(contentText).toMatch(/Beto:.*casilla \(6,5\)/);
    expect(contentText).toContain('distancias:');
    expect(contentText).toContain('Beto cuerpo a cuerpo (1 casilla)');
  });

  test('iniciar_combate con terreno desconocido no falla y decide como si no llegara', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    g.c.scene.place = 'Una cueva profunda';
    const unknown = runTool(g, {
      id: 'combate-raro',
      name: 'iniciar_combate',
      arguments: JSON.stringify({
        adversarios: [{ nombre: 'Bandido', cantidad: 1 }],
        terreno: 'superficie inventada',
      }),
    });
    expect(unknown.failed).toBeUndefined();
    expect(g.c.scene.board?.theme).toBe('cave');

    const g2 = makePartidaGame([makePc('p2', 'Lyra')]);
    g2.c.scene.place = 'Un lugar cualquiera';
    const known = runTool(g2, {
      id: 'combate-bosque',
      name: 'iniciar_combate',
      arguments: JSON.stringify({
        adversarios: [{ nombre: 'Bandido', cantidad: 1 }],
        terreno: 'bosque',
      }),
    });
    expect(known.failed).toBeUndefined();
    expect(g2.c.scene.board?.theme).toBe('forest');
  });

  test('saySchema acepta square y /say lo añade solo a lo que lee el DJ', async () => {
    expect(saySchema.parse({ text: 'Hola', aside: false, square: { x: 12, y: 4 } }).square).toEqual({ x: 12, y: 4 });
    expect(saySchema.safeParse({ text: 'Hola', aside: false, square: { x: 70, y: 4 } }).success).toBe(false);
    const plan = {
      name: 'entregar_plan',
      arguments: JSON.stringify({
        titulo: 'Tablero',
        gancho: 'G',
        mundo: 'M',
        situacion: 'S',
        frentes: ['F'],
        secretos: ['X'],
        pnj: ['P'],
        lugares: ['L'],
        escena_inicial: 'Empieza.',
        tono: 'Aventura',
      }),
    };
    const app = makeJuegoApp({
      steps: [
        { calls: [plan] },
        { text: 'Empieza la escena.' },
        { text: 'El DJ responde.' },
      ],
    });
    try {
      const campaign = await createCampaign(app.app, 'tok-ana', 'Tablero');
      const char = await createCharacter(app.app, 'tok-ana', 'Kael');
      await app.app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
        method: 'POST',
        headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
        body: JSON.stringify({ characterId: char.id }),
      });
      const start = await app.app.request(`/dh/api/campaigns/${campaign.id}/start`, {
        method: 'POST',
        headers: authHeaders('tok-ana'),
      });
      expect(start.status).toBe(202);
      await waitFor(async () => {
        const res = await app.app.request(`/dh/api/campaigns/${campaign.id}`, {
          headers: authHeaders('tok-ana'),
        });
        const view = (await res.json()) as CampaignView;
        return view.status === 'playing' && view.turn.status === 'idle';
      });
      app.db.tx(() => {
        const doc = app.db.getCampaign(campaign.id)!;
        doc.scene.board = createBoard({
          seedText: 'say-square',
          theme: 'field',
          pcs: [char.id],
          enemies: [],
        });
        app.db.saveCampaign(doc);
      });
      const token = app.db.getCampaign(campaign.id)!.scene.board!.tokens.find((entry) => entry.id === char.id)!;
      const distance = gap(token, { x: 12, y: 4 });
      const say = await app.app.request(`/dh/api/campaigns/${campaign.id}/say`, {
        method: 'POST',
        headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
        body: JSON.stringify({ text: 'Voy hacia allí.', aside: false, square: { x: 12, y: 4 } }),
      });
      expect(say.status).toBe(202);
      await waitFor(() => app.llm.requests.length >= 3); // plan, apertura y esta respuesta
      const request = app.llm.requests[app.llm.requests.length - 1]!;
      const userText = request.messages
        .filter((message) => message.role === 'user')
        .map((message) => message.content)
        .join('\n');
      expect(userText).toContain(
        `[quiere llegar a la casilla 12,4, a ${distance} casilla${distance === 1 ? '' : 's'}]`,
      );
      const messages = app.db.pageMessages(campaign.id, null, 40).messages;
      const player = messages.find((message) => message.kind === 'player' && message.text.includes('Voy hacia allí.'));
      expect(player?.text).toBe('Voy hacia allí.');
      expect(player?.text).not.toContain('casilla 12,4');
    } finally {
      app.cleanup();
    }
  });

  test('POST /walk mueve la ficha propia sin mensaje, turno ni deshacer, y exige tablero libre', async () => {
    const { app, db, table } = makeTestApp();
    const campaign = await createCampaign(app, 'tok-ana', 'Walk');
    const kael = await createCharacter(app, 'tok-ana', 'Kael');
    await app.request(`/dh/api/campaigns/${campaign.id}/seat`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ characterId: kael.id }),
    });
    const def = content.ix.pack.adversaries[0]!;
    const adv = adversary('adv-walk', 'close');
    adv.defId = def.id;
    adv.name = def.name;
    table.updateTable(campaign.id, (g) => {
      g.c.status = 'playing';
      g.c.fear = 1;
      g.c.scene.id = 'scene-walk';
      g.c.scene.kind = 'combat';
      g.c.scene.adversaries = [adv];
      openBoard(g, 'field');
      setFlatBoard(g, { [kael.id]: { x: 2, y: 5 }, [adv.id]: { x: 14, y: 5 } });
    });
    const loaded = table.loadTable(campaign.id)!;
    const board = loaded.c.scene.board!;
    const blockers = new Set([adv.id]);
    const reachable = walkable(board, kael.id, blockers);
    const current = squareOfToken(board, kael.id);
    const currentIdx = tileIndex(board.width, current.x, current.y);
    const destination = [...reachable.entries()].find(
      ([idx, cost]) => idx !== currentIdx && cost > 0,
    );
    expect(destination).toBeTruthy();
    const [idx] = destination!;
    const target = { x: idx % board.width, y: Math.floor(idx / board.width) };
    const beforeMessages = db.pageMessages(campaign.id, null, 40).messages.length;
    const res = await app.request(`/dh/api/campaigns/${campaign.id}/walk`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify(target),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const after = table.loadTable(campaign.id)!;
    expect(squareOfToken(after.c.scene.board!, kael.id)).toEqual(target);
    expect(db.pageMessages(campaign.id, null, 40).messages).toHaveLength(beforeMessages);
    expect(after.c.turn.status).toBe('idle');
    expect(after.c.turn.pending).toBeNull();
    expect(table.hasSnapshot(campaign.id, 'input')).toBe(false);
    expect(after.c.scene.board!.from[kael.id]).toEqual(current);

    const outOfReach = await app.request(`/dh/api/campaigns/${campaign.id}/walk`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify({ x: 14, y: 10 }),
    });
    expect(outOfReach.status).toBe(400);

    table.updateTable(campaign.id, (g) => {
      const pc = g.pcs.get(kael.id)!;
      pc.conditions.push({ id: 'restrained', name: 'Apresado', until: '', from: '', scene: false });
    });
    const restrained = await app.request(`/dh/api/campaigns/${campaign.id}/walk`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify(target),
    });
    expect(restrained.status).toBe(400);

    table.updateTable(campaign.id, (g) => {
      const pc = g.pcs.get(kael.id)!;
      pc.conditions = [];
      g.c.scene.board = null;
    });
    const noBoard = await app.request(`/dh/api/campaigns/${campaign.id}/walk`, {
      method: 'POST',
      headers: authHeaders('tok-ana', { 'content-type': 'application/json' }),
      body: JSON.stringify(target),
    });
    expect(noBoard.status).toBe(400);
  });
});
