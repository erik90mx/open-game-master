import type { FilaEquipo } from '../equipo.ts';

export type DollPlaceId =
  | 'head'
  | 'cloak'
  | 'wrists'
  | 'hands'
  | 'feet'
  | 'eyes'
  | 'neck'
  | 'body'
  | 'waist'
  | 'ring'
  | 'held'
  | 'shield'
  | 'other'
  | 'mount';

export const DOLL_PLACES: readonly DollPlaceId[];

export type DollPlace = {
  id: DollPlaceId;
  label: string;
  goes: string;
  rule: string;
  side: 'left' | 'right' | 'below';
  at: { x: number; y: number } | null;
};

export const DOLL_PLACE: Record<DollPlaceId, DollPlace>;

export function isHeldFocus(item: FilaEquipo): boolean;
export function dollPlaceOf(item: FilaEquipo): DollPlaceId | null;
export function dollDropPlace(
  item: FilaEquipo,
  equipment: FilaEquipo[],
  when: { inCombat: boolean; myTurn: boolean },
): DollPlaceId | null;
export function dollLiftPlace(
  item: FilaEquipo,
  equipment: FilaEquipo[],
  when: { inCombat: boolean; myTurn: boolean },
): DollPlaceId | null;

export type DollTile = {
  place: DollPlace;
  fits: FilaEquipo[];
  worn: FilaEquipo[];
  idle: FilaEquipo[];
};

export type DollView = {
  tiles: Record<DollPlaceId, DollTile>;
  unsaid: boolean;
};

type Translator = (key: string, vars?: Record<string, string | number>) => string;

export function dollView(
  equipment: FilaEquipo[],
  armor: { armorName: string | null; shieldName: string | null },
): DollView;
export function dollTileLine(
  tile: DollTile,
  t?: Translator,
  itemLabel?: (name: string) => string,
): string;
export function dollTileNames(tile: DollTile, itemLabel?: (name: string) => string): string;
export function dollTileLabel(
  tile: DollTile,
  t?: Translator,
  itemLabel?: (name: string) => string,
): string;
