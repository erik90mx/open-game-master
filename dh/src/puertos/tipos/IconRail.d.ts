import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type IconRailItem<T extends string = string> = {
  value: T;
  label: ReactNode;
  icon: LucideIcon;
  tip?: ReactNode;
  badge?: number;
  dot?: 'red' | 'amber';
  accent?: 'gold' | 'ember';
  tour?: string;
};

export function IconRail<T extends string>(props: {
  items: IconRailItem<T>[];
  value: T;
  onChange: (value: T) => void;
  orientation?: 'vertical' | 'horizontal';
  tipSide?: 'top' | 'bottom' | 'left' | 'right';
  wrap?: boolean;
  className?: string;
}): ReactNode;
