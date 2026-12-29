import type { ComponentType, ReactNode } from 'react';

export type MapOverlay = {
  ruler?: { path: Array<{ x: number; y: number }>; label: string; overBudget: boolean } | null;
  selectedTokenId?: string | null;
  [key: string]: unknown;
};

export interface BattleMapGridProps {
  view: unknown;
  sheets: readonly unknown[];
  painted?: HTMLCanvasElement | null;
  pits?: unknown;
  genre?: string | null;
  faces?: Map<string, string>;
  onTileClick?: (x: number, y: number) => void;
  onTileHover?: (x: number, y: number | null) => void;
  onTokenClick?: (tokenId: string) => void;
  onTokenHover?: (tokenId: string | null) => void;
  everyTileClickable?: boolean;
  tapPreview?: boolean;
  overlay?: MapOverlay;
  fx?: readonly unknown[];
  onFxPlayed?: (ids: string[]) => void;
  onLabelClick?: (label: unknown) => void;
}

export const BattleMapGrid: ComponentType<BattleMapGridProps>;
export type BattleMapGridNode = ReactNode;
