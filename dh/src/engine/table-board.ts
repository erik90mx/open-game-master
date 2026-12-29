import type {
  AdversaryInstance,
  Board,
  BoardTheme,
  Character,
  Range,
  Square,
} from '../shared/types.ts';
import {
  SQUARES,
  addEnemies,
  createBoard,
  gap,
  healTokens,
  inSight,
  rangeOfGap,
  spotToHit,
  syncDistances,
  themeFor,
  themeIn,
} from './board.ts';
import { RuleError } from './error.ts';
import { rangeName } from './game.ts';
import type { Game } from './game.ts';

type Combatant = Character | AdversaryInstance;

function themeOfScene(g: Game, theme?: BoardTheme | string | null): BoardTheme {
  const explicit = theme ? themeIn(theme) : null;
  if (explicit) return explicit;
  const env = g.c.scene.environmentId ? g.ix.environment(g.c.scene.environmentId) : undefined;
  return themeFor([env?.name ?? '', g.c.scene.place, g.c.scene.title, g.c.scene.text]);
}

export function refreshBoard(g: Game): void {
  const board = g.c.scene.board;
  if (!board) return;
  const pcIds = [...g.pcs.keys()];
  const adversaryIds = g.c.scene.adversaries.map((adversary) => adversary.id);
  healTokens(board, pcIds, adversaryIds);
  const alivePcIds = [...g.pcs.values()]
    .filter((pc) => pc.status === 'alive')
    .map((pc) => pc.id);
  syncDistances(board, g.c.scene.adversaries, alivePcIds);
}

export function openBoard(g: Game, theme?: BoardTheme | string | null): Board {
  const board = createBoard({
    seedText: `${g.c.id}:${g.c.scene.id}`,
    theme: themeOfScene(g, theme),
    pcs: [...g.pcs.keys()],
    enemies: g.c.scene.adversaries.map((adversary) => ({
      id: adversary.id,
      range: adversary.range,
    })),
  });
  g.c.scene.board = board;
  refreshBoard(g);
  return board;
}

export function reinforceBoard(g: Game, enemies: { id: string; range: Range }[]): Board | null {
  const board = g.c.scene.board;
  if (!board) return null;
  addEnemies(board, enemies);
  refreshBoard(g);
  return board;
}

function resolveCombatant(g: Game, who: Combatant | string): Combatant {
  if (typeof who !== 'string') return who;
  const pc = g.pcs.get(who);
  if (pc) return pc;
  const adversary = g.c.scene.adversaries.find(
    (entry) => entry.id === who || entry.name.toLowerCase() === who.toLowerCase(),
  );
  if (adversary) return adversary;
  throw new RuleError(`No se encontró "${who}" en el tablero.`);
}

function defaultLabel(g: Game, who: Combatant): string {
  if ('classId' in who) {
    const weaponId = who.equip?.primary ?? who.equip?.secondary;
    const weapon = weaponId ? g.ix.weapon(weaponId) : undefined;
    return weapon?.name ?? 'su ataque';
  }
  const def = g.ix.adversary(who.defId);
  return def?.attack.name ?? 'su ataque';
}

export function rivalBlockers(g: Game, who: Combatant): Set<string> {
  if ('classId' in who) {
    return new Set(
      g.c.scene.adversaries
        .filter((adversary) => !adversary.defeated && adversary.hp > 0)
        .map((adversary) => adversary.id),
    );
  }
  return new Set(
    [...g.pcs.values()].filter((pc) => pc.status === 'alive').map((pc) => pc.id),
  );
}

export interface PlaceToHitOptions {
  still?: boolean;
  label?: string;
}

export function placeToHit(
  g: Game,
  whoRef: Combatant | string,
  targetIds: readonly string[],
  range: Range,
  options: PlaceToHitOptions = {},
): Square | null {
  const board = g.c.scene.board;
  if (!board) return null;
  const who = resolveCombatant(g, whoRef);
  refreshBoard(g);
  const token = board.tokens.find((entry) => entry.id === who.id);
  if (!token) return null;
  const blockers = rivalBlockers(g, who);
  const still = Boolean(options.still);
  const spot = spotToHit(board, who.id, targetIds, range, { still, blockers });
  if (spot) {
    token.x = spot.x;
    token.y = spot.y;
    refreshBoard(g);
    return { x: spot.x, y: spot.y };
  }

  const targets = targetIds
    .map((id) => board.tokens.find((entry) => entry.id === id))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  const current = { x: token.x, y: token.y };
  const unseen = targets.find((target) => !inSight(board, who.id, target.id));
  if (unseen) {
    throw new RuleError(`${who.name} no tiene línea de visión hacia ${targetName(g, unseen.id) ?? unseen.id}.`);
  }
  const worst =
    [...targets].sort((a, b) => gap(current, b) - gap(current, a))[0] ?? null;
  if (!worst) return null;
  const distance = gap(current, worst);
  const label = options.label ?? defaultLabel(g, who);
  const advance = still ? 0 : 6;
  const reach = Number.isFinite(SQUARES[range]) ? SQUARES[range] + advance : null;
  const reachText =
    reach === null
      ? 'cualquier distancia'
      : String(reach);
  const advanceText = still ? 'sin moverse' : 'contando su avance';
  throw new RuleError(
    `${targetName(g, worst.id) ?? worst.id} está ${rangeName(rangeOfGap(distance))} (a ${distance} casilla${distance === 1 ? '' : 's'}) y con ${label} ${who.name} llega a ${reachText} ${advanceText}. Pide Agilidad para acercarse o usa mover.`,
  );
}

function targetName(g: Game, id: string): string | null {
  const pc = g.pcs.get(id);
  if (pc) return pc.name;
  return g.c.scene.adversaries.find((adversary) => adversary.id === id)?.name ?? null;
}
