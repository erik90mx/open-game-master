import type { HTMLAttributes, ReactNode } from 'react';
import type { GearMove } from '../../engine/gear.ts';
import type { FilaEquipo } from '../equipo.ts';
import type { PendingAsk } from '@/components/sheet/SheetGearRow';
import type { DollDrag } from '@/components/sheet/SheetDollDrag';

export function SheetPaperdoll(props: {
  sheet: { name: string; equipment: FilaEquipo[] };
  armor: { armorName: string | null; shieldName: string | null };
  mine: boolean;
  corrects: boolean;
  inCombat: boolean;
  myTurn: boolean;
  dead: boolean;
  busy: boolean;
  pending: PendingAsk | null;
  onPending: (pending: PendingAsk | null) => void;
  onGear: (gear: { key: string; move: GearMove }) => void;
  drag?: DollDrag | null;
  canDrag?: boolean;
  lifts?: (item: FilaEquipo) => boolean;
  dragSource?: HTMLAttributes<HTMLDivElement>;
}): ReactNode;
