import { IconRail, type IconRailItem } from '@/components/ui/IconRail';
import type { PestanaMesa } from './pestanas.ts';

export interface RailMesaProps {
  items: IconRailItem<PestanaMesa>[];
  value: PestanaMesa;
  onChange: (value: PestanaMesa) => void;
}

export function RailMesa({ items, value, onChange }: RailMesaProps) {
  return <IconRail items={items} value={value} onChange={onChange} tipSide="left" />;
}

