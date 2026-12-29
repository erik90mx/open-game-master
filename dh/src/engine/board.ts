import { fnv1a, generateBattleMap, mulberry32 } from '@/lib/battlemap/generate';
import { coverBetween, hasLineOfSight } from '@/lib/battlemap/los';
import { findPath, reachableTiles } from '@/lib/battlemap/movement';
import { blocksMove, chebyshev, tileAt, tileIndex } from '@/lib/battlemap/types';
import type {
  AdversaryInstance,
  Board,
  BoardTheme,
  BoardToken,
  Range,
  Square,
} from '../shared/types.ts';

/** Casillas que cubre cada distancia (SRD, Defined Ranges). */
export const SQUARES: Record<Range, number> = {
  melee: 1,
  veryClose: 3,
  close: 6,
  far: 12,
  veryFar: Infinity,
};

const RANGE_ORDER: readonly Range[] = ['melee', 'veryClose', 'close', 'far', 'veryFar'];

export function gap(a: Square, b: Square): number {
  return chebyshev(a.x, a.y, b.x, b.y);
}

export function rangeOfGap(n: number): Range {
  if (n <= SQUARES.melee) return 'melee';
  if (n <= SQUARES.veryClose) return 'veryClose';
  if (n <= SQUARES.close) return 'close';
  if (n <= SQUARES.far) return 'far';
  return 'veryFar';
}

function bandOf(range: Range): [number, number] {
  if (range === 'melee') return [1, 1];
  if (range === 'veryClose') return [2, 3];
  if (range === 'close') return [4, 6];
  if (range === 'far') return [7, 12];
  return [13, Infinity];
}

function bandDistance(distance: number, range: Range): number {
  const [min, max] = bandOf(range);
  if (distance < min) return min - distance;
  if (distance > max) return distance - max;
  return 0;
}

const THEME_WORDS: readonly [BoardTheme, readonly string[]][] = [
  ['cave', ['cueva', 'caverna', 'mina', 'tunel', 'gruta', 'cave', 'cavern', 'mine', 'tunnel', 'grotto']],
  ['forest', ['bosque', 'selva', 'arboleda', 'jardin', 'forest', 'jungle', 'grove', 'garden', 'wood']],
  ['swamp', ['pantano', 'cienaga', 'marisma', 'swamp', 'marsh', 'bog', 'mire']],
  [
    'riverside',
    [
      'rio',
      'orilla',
      'ribera',
      'lago',
      'playa',
      'costa',
      'puerto',
      'muelle',
      'puente',
      'riverside',
      'river',
      'shore',
      'bank',
      'lake',
      'beach',
      'coast',
      'harbour',
      'harbor',
      'port',
      'dock',
      'pier',
      'bridge',
    ],
  ],
  [
    'interior',
    [
      'taberna',
      'casa',
      'sala',
      'salon',
      'torre',
      'castillo',
      'templo',
      'biblioteca',
      'mazmorra',
      'cripta',
      'pasillo',
      'almacen',
      'posada',
      'interior',
      'indoor',
      'tavern',
      'house',
      'room',
      'hall',
      'tower',
      'castle',
      'temple',
      'library',
      'dungeon',
      'crypt',
      'corridor',
      'storage',
      'inn',
    ],
  ],
  [
    'field',
    [
      'field',
      'campo',
      'pradera',
      'llanura',
      'descampado',
      'meadow',
      'plain',
      'grassland',
      'outdoor',
      'open',
      'countryside',
    ],
  ],
];

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function themeIn(text: string): BoardTheme | null {
  if (!text) return null;
  const plain = normalize(text);
  for (const [theme, words] of THEME_WORDS) {
    if (words.some((word) => new RegExp(`\\b${word}(?:s|es)?\\b`, 'u').test(plain))) {
      return theme;
    }
  }
  return null;
}

export function themeFor(texts: string[]): BoardTheme {
  for (const text of texts) {
    const theme = themeIn(text);
    if (theme) return theme;
  }
  return 'field';
}

export interface BoardEnemy {
  id: string;
  range: Range;
}

export interface CreateBoardInput {
  seedText: string;
  theme: BoardTheme;
  pcs: string[];
  enemies: BoardEnemy[];
}

function isOpen(board: Pick<Board, 'terrain' | 'width' | 'height'>, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= board.width || y >= board.height) return false;
  return !blocksMove(tileAt(board.terrain, board.width, x, y));
}

export function freeSquare(board: Board, square: Square, ignoreId?: string): boolean {
  if (!isOpen(board, square.x, square.y)) return false;
  return !board.tokens.some(
    (token) => token.id !== ignoreId && token.x === square.x && token.y === square.y,
  );
}

function connectedFrom(
  board: Pick<Board, 'terrain' | 'width' | 'height'>,
  from: Square,
): Set<number> {
  const seen = reachableTiles(
    board.terrain,
    board.width,
    board.height,
    new Set<number>(),
    from,
    Infinity,
  );
  seen.set(tileIndex(board.width, from.x, from.y), 0);
  return new Set(seen.keys());
}

function nearestOf(point: Square, squares: readonly Square[]): { square: Square; distance: number } | null {
  let best: { square: Square; distance: number } | null = null;
  for (const square of squares) {
    const distance = gap(point, square);
    if (!best || distance < best.distance) best = { square, distance };
  }
  return best;
}

function openSquares(
  board: Pick<Board, 'terrain' | 'width' | 'height'>,
  occupied: ReadonlySet<number>,
  connected?: ReadonlySet<number>,
): Square[] {
  const out: Square[] = [];
  for (let y = 0; y < board.height; y += 1) {
    for (let x = 0; x < board.width; x += 1) {
      const idx = tileIndex(board.width, x, y);
      if (!isOpen(board, x, y) || occupied.has(idx)) continue;
      if (connected && !connected.has(idx)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function pickEnemySquare(
  board: Pick<Board, 'terrain' | 'width' | 'height'>,
  pcSquares: readonly Square[],
  enemySquares: readonly Square[],
  range: Range,
  occupied: ReadonlySet<number>,
  rng: () => number,
): Square | null {
  if (pcSquares.length === 0) return null;
  const boardBox = { terrain: board.terrain, width: board.width, height: board.height };
  const anchor = pcSquares[0]!;
  const connected = connectedFrom(boardBox, anchor);
  const candidates = openSquares(boardBox, occupied, connected);
  const pool = candidates.length > 0 ? candidates : openSquares(boardBox, occupied);
  if (pool.length === 0) return null;

  const scored = shuffle([...pool], rng).map((square, order) => {
    const nearest = nearestOf(square, pcSquares)!;
    const distance = bandDistance(nearest.distance, range);
    const inBand = nearest.distance >= bandOf(range)[0] && nearest.distance <= bandOf(range)[1];
    const sight = hasLineOfSight(
      board.terrain,
      board.width,
      square.x,
      square.y,
      nearest.square.x,
      nearest.square.y,
    );
    const apart = enemySquares.every((other) => gap(square, other) >= 2);
    const spread = Math.max(...pcSquares.map((pc) => gap(square, pc)));
    return { square, order, distance, near: nearest.distance, spread, inBand, sight, apart };
  });
  scored.sort((a, b) => {
    if (a.inBand !== b.inBand) return a.inBand ? -1 : 1;
    if (!a.inBand && a.distance !== b.distance) return a.distance - b.distance;
    if (a.sight !== b.sight) return a.sight ? -1 : 1;
    if (a.apart !== b.apart) return a.apart ? -1 : 1;
    if (a.spread !== b.spread) return a.spread - b.spread;
    if (a.near !== b.near) return a.near - b.near;
    return a.order - b.order;
  });
  return scored[0]!.square;
}

function addToken(board: Board, token: BoardToken): void {
  board.tokens.push(token);
  board.from[token.id] = { x: token.x, y: token.y };
}

export function createBoard(input: CreateBoardInput): Board {
  const hash = fnv1a(input.seedText);
  const id = `t-${hash.toString(36)}`;
  const rng = mulberry32(hash);
  let maxRange: Range = 'melee';
  for (const enemy of input.enemies) {
    if (RANGE_ORDER.indexOf(enemy.range) > RANGE_ORDER.indexOf(maxRange)) maxRange = enemy.range;
  }
  const width = maxRange === 'far' ? 20 : maxRange === 'veryFar' ? 24 : 16;
  const height = maxRange === 'far' ? 14 : maxRange === 'veryFar' ? 16 : 12;
  const map = generateBattleMap({
    seed: hash,
    width,
    height,
    theme: input.theme,
    pcCount: 1,
    enemyCount: input.enemies.length,
  });

  const board: Board = {
    id,
    theme: map.theme,
    ambient: map.ambient,
    width: map.width,
    height: map.height,
    terrain: map.terrain,
    lights: map.lights.map((light) => ({
      x: light.x,
      y: light.y,
      radius: light.brightRadius,
    })),
    tokens: [],
    from: {},
  };

  const occupied = new Set<number>();
  const terrainBox = { terrain: board.terrain, width: board.width, height: board.height };
  let anchor = map.pcSpawns[0];
  if (!anchor || !isOpen(board, anchor.x, anchor.y)) {
    const first = openSquares(board, occupied)[0];
    anchor = first ?? { x: Math.floor(board.width / 2), y: Math.floor(board.height / 2) };
  }
  const pcSquares: Square[] = [];
  const putPc = (pcId: string, square: Square): void => {
    const token: BoardToken = { id: pcId, kind: 'pc', x: square.x, y: square.y };
    addToken(board, token);
    occupied.add(tileIndex(board.width, square.x, square.y));
    pcSquares.push({ x: square.x, y: square.y });
  };

  if (input.pcs.length > 0) {
    putPc(input.pcs[0]!, anchor);
    const near = openSquares(terrainBox, occupied)
      .filter((square) => gap(square, anchor) <= 2)
      .filter(
        (square) =>
          findPath(
            board.terrain,
            board.width,
            board.height,
            new Set<number>(),
            anchor,
            square,
          ) !== null,
      );
    const ordered = shuffle(near, rng).sort((a, b) => gap(a, anchor) - gap(b, anchor));
    for (const pcId of input.pcs.slice(1)) {
      let square = ordered.find((entry) => !occupied.has(tileIndex(board.width, entry.x, entry.y)));
      if (!square) {
        const connected = connectedFrom(terrainBox, anchor);
        const fallback = openSquares(terrainBox, occupied, connected).sort(
          (a, b) => gap(a, anchor) - gap(b, anchor),
        );
        square = fallback[0];
      }
      if (!square) {
        square = openSquares(terrainBox, occupied)[0] ?? anchor;
      }
      putPc(pcId, square);
    }
  }

  const enemySquares: Square[] = [];
  for (const enemy of input.enemies) {
    if (board.tokens.some((token) => token.id === enemy.id)) continue;
    const square =
      pickEnemySquare(board, pcSquares, enemySquares, enemy.range, occupied, rng) ??
      openSquares(terrainBox, occupied)[0] ??
      anchor;
    const token: BoardToken = { id: enemy.id, kind: 'enemy', x: square.x, y: square.y };
    addToken(board, token);
    occupied.add(tileIndex(board.width, square.x, square.y));
    enemySquares.push({ x: square.x, y: square.y });
  }

  return board;
}

export function addEnemies(board: Board, enemies: BoardEnemy[]): Board {
  const pending = enemies.filter((enemy) => !board.tokens.some((token) => token.id === enemy.id));
  if (pending.length === 0) return board;
  const rng = mulberry32(fnv1a(`${board.id}:${pending.map((enemy) => enemy.id).join(',')}`));
  const pcSquares = board.tokens
    .filter((token) => token.kind === 'pc')
    .map((token) => ({ x: token.x, y: token.y }));
  const enemySquares = board.tokens
    .filter((token) => token.kind === 'enemy')
    .map((token) => ({ x: token.x, y: token.y }));
  const occupied = new Set<number>(
    board.tokens.map((token) => tileIndex(board.width, token.x, token.y)),
  );
  for (const enemy of pending) {
    const square =
      pickEnemySquare(board, pcSquares, enemySquares, enemy.range, occupied, rng) ??
      openSquares(board, occupied)[0];
    if (!square) break;
    addToken(board, { id: enemy.id, kind: 'enemy', x: square.x, y: square.y });
    occupied.add(tileIndex(board.width, square.x, square.y));
    enemySquares.push({ x: square.x, y: square.y });
  }
  return board;
}

export function healTokens(
  board: Board,
  pcIds: readonly string[],
  adversaryIds: readonly string[],
): void {
  const valid = new Set<string>([...pcIds, ...adversaryIds]);
  board.tokens = board.tokens.filter((token) => valid.has(token.id));
  for (const id of Object.keys(board.from)) {
    if (!valid.has(id)) delete board.from[id];
  }
  for (const token of board.tokens) {
    if (!board.from[token.id]) board.from[token.id] = { x: token.x, y: token.y };
  }
  const present = new Set(board.tokens.map((token) => token.id));
  const occupied = new Set<number>(
    board.tokens.map((token) => tileIndex(board.width, token.x, token.y)),
  );
  const group = board.tokens.find((token) => token.kind === 'pc') ?? board.tokens[0];
  const firstOpen = group ? null : openSquares(board, occupied)[0];
  const anchor: Square = group
    ? { x: group.x, y: group.y }
    : (firstOpen ?? { x: Math.floor(board.width / 2), y: Math.floor(board.height / 2) });
  const connected = connectedFrom(board, anchor);
  const placeNearGroup = (id: string, kind: BoardToken['kind']): void => {
    const free = openSquares(board, occupied, connected).sort(
      (a, b) => gap(a, anchor) - gap(b, anchor) || a.y - b.y || a.x - b.x,
    );
    const square = free[0] ?? openSquares(board, occupied)[0];
    if (!square) return;
    const token: BoardToken = { id, kind, x: square.x, y: square.y };
    board.tokens.push(token);
    board.from[id] = { x: square.x, y: square.y };
    occupied.add(tileIndex(board.width, square.x, square.y));
  };
  for (const id of pcIds) {
    if (!present.has(id)) {
      placeNearGroup(id, 'pc');
      present.add(id);
    }
  }
  for (const id of adversaryIds) {
    if (!present.has(id)) {
      placeNearGroup(id, 'enemy');
      present.add(id);
    }
  }
}

function squareOf(board: Board, id: string): Square | null {
  const token = board.tokens.find((entry) => entry.id === id);
  return token ? { x: token.x, y: token.y } : null;
}

function sightBetween(board: Board, a: Square, b: Square): boolean {
  return gap(a, b) <= 1 || hasLineOfSight(board.terrain, board.width, a.x, a.y, b.x, b.y);
}

export function inSight(board: Board, a: string, b: string): boolean {
  if (a === b) return true;
  const from = squareOf(board, a);
  const to = squareOf(board, b);
  if (!from || !to) return false;
  return sightBetween(board, from, to);
}

export function covered(board: Board, a: string, b: string): boolean {
  const from = squareOf(board, a);
  const to = squareOf(board, b);
  if (!from || !to) return false;
  return coverBetween(board.terrain, board.width, board.height, from.x, from.y, to.x, to.y) > 0;
}

export function walkable(
  board: Board,
  id: string,
  blockers: ReadonlySet<string>,
): Map<number, number> {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token) return new Map();
  const start = board.from[id] ?? { x: token.x, y: token.y };
  if (!isOpen(board, start.x, start.y)) return new Map();
  const occupied = new Set<number>();
  const passable = new Set<number>();
  for (const other of board.tokens) {
    if (other.id === id) continue;
    const idx = tileIndex(board.width, other.x, other.y);
    occupied.add(idx);
    if (!blockers.has(other.id)) passable.add(idx);
  }
  const reach = reachableTiles(
    board.terrain,
    board.width,
    board.height,
    occupied,
    start,
    6,
    1,
    false,
    { passable },
  );
  const startIdx = tileIndex(board.width, start.x, start.y);
  if (!occupied.has(startIdx)) reach.set(startIdx, 0);
  return reach;
}

export interface SpotHitOptions {
  still?: boolean;
  blockers?: ReadonlySet<string>;
}

const NO_BLOCKERS: ReadonlySet<string> = new Set<string>();

export function spotToHit(
  board: Board,
  id: string,
  targetIds: readonly string[],
  range: Range,
  options: SpotHitOptions = {},
): Square | null {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token) return null;
  const targets = targetIds
    .map((targetId) => board.tokens.find((entry) => entry.id === targetId))
    .filter((entry): entry is BoardToken => Boolean(entry));
  const limit = SQUARES[range];
  const reaches = (spot: Square): boolean =>
    targets.every(
      (target) => gap(spot, target) <= limit && sightBetween(board, spot, target),
    );
  const current = { x: token.x, y: token.y };
  if (reaches(current)) return current;
  if (options.still) return null;

  const spots = walkable(board, id, options.blockers ?? NO_BLOCKERS);
  const candidates: Array<{ spot: Square; cost: number; cover: boolean; order: number }> = [];
  for (const [idx, cost] of spots) {
    const spot = { x: idx % board.width, y: Math.floor(idx / board.width) };
    if (!reaches(spot)) continue;
    const hasCover = targets.some(
      (target) =>
        coverBetween(
          board.terrain,
          board.width,
          board.height,
          spot.x,
          spot.y,
          target.x,
          target.y,
        ) > 0,
    );
    candidates.push({ spot, cost, cover: hasCover, order: idx });
  }
  candidates.sort(
    (a, b) => a.cost - b.cost || Number(a.cover) - Number(b.cover) || a.order - b.order,
  );
  return candidates[0]?.spot ?? null;
}

export function spotInBand(
  board: Board,
  id: string,
  targetIds: readonly string[],
  range: Range,
  blockers: ReadonlySet<string> = NO_BLOCKERS,
): Square | null {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token) return null;
  const targets = targetIds
    .map((targetId) => board.tokens.find((entry) => entry.id === targetId))
    .filter((entry): entry is BoardToken => Boolean(entry));
  if (targets.length === 0) return null;
  const current = { x: token.x, y: token.y };
  const occupied = new Set<number>();
  const passable = new Set<number>();
  for (const other of board.tokens) {
    if (other.id === id) continue;
    const idx = tileIndex(board.width, other.x, other.y);
    occupied.add(idx);
    if (!blockers.has(other.id)) passable.add(idx);
  }
  const reach = reachableTiles(
    board.terrain,
    board.width,
    board.height,
    occupied,
    current,
    Infinity,
    1,
    false,
    { passable },
  );
  const startIdx = tileIndex(board.width, current.x, current.y);
  if (!occupied.has(startIdx)) reach.set(startIdx, 0);
  const d = (square: Square): number =>
    Math.min(...targets.map((target) => gap(square, target)));
  const candidates: Array<{
    spot: Square;
    distance: number;
    band: number;
    sight: boolean;
    near: number;
    cost: number;
    order: number;
  }> = [];
  for (const [idx, cost] of reach) {
    const spot = { x: idx % board.width, y: Math.floor(idx / board.width) };
    const distance = d(spot);
    const inBand = distance >= bandOf(range)[0] && distance <= bandOf(range)[1];
    const sight = targets.some((target) => sightBetween(board, spot, target));
    candidates.push({
      spot,
      distance,
      band: inBand ? 0 : bandDistance(distance, range),
      sight,
      near: gap(spot, current),
      cost,
      order: idx,
    });
  }
  candidates.sort((a, b) => {
    if (a.band !== b.band) return a.band - b.band;
    if (a.sight !== b.sight) return a.sight ? -1 : 1;
    if (a.near !== b.near) return a.near - b.near;
    if (a.cost !== b.cost) return a.cost - b.cost;
    return a.order - b.order;
  });
  return candidates[0]?.spot ?? null;
}

export function stepTowards(
  board: Board,
  id: string,
  goals: readonly Square[],
  blockers: ReadonlySet<string> = NO_BLOCKERS,
): Square | null {
  const token = board.tokens.find((entry) => entry.id === id);
  if (!token || goals.length === 0) return null;
  const distanceOf = (square: Square): number =>
    Math.min(...goals.map((goal) => gap(square, goal)));
  const current = { x: token.x, y: token.y };
  const currentDistance = distanceOf(current);
  const reach = walkable(board, id, blockers);
  let best: { square: Square; distance: number; cost: number; order: number } | null = null;
  for (const [idx, cost] of reach) {
    const square = { x: idx % board.width, y: Math.floor(idx / board.width) };
    const distance = distanceOf(square);
    if (
      !best ||
      distance < best.distance ||
      (distance === best.distance && cost < best.cost) ||
      (distance === best.distance && cost === best.cost && idx < best.order)
    ) {
      best = { square, distance, cost, order: idx };
    }
  }
  if (!best || best.distance >= currentDistance) return null;
  return best.square;
}

export function syncDistances(
  board: Board,
  adversaries: AdversaryInstance[],
  alivePcIds: readonly string[],
): void {
  const pcs = alivePcIds
    .map((id) => ({ id, square: squareOf(board, id) }))
    .filter((entry): entry is { id: string; square: Square } => entry.square !== null);
  for (const adversary of adversaries) {
    const token = squareOf(board, adversary.id);
    if (!token) continue;
    const ranges: Record<string, Range> = {};
    let nearest = Infinity;
    const engaged: string[] = [];
    for (const pc of pcs) {
      const distance = gap(token, pc.square);
      ranges[pc.id] = rangeOfGap(distance);
      if (distance < nearest) nearest = distance;
      if (distance <= 1) engaged.push(pc.id);
    }
    adversary.ranges = ranges;
    adversary.engaged = engaged;
    if (nearest !== Infinity) adversary.range = rangeOfGap(nearest);
  }
}
