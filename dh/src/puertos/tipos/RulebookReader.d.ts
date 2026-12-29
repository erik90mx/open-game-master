import type { ReactNode } from 'react';

export function RulebookReader(props: {
  startAt?: string;
  startAnchor?: string;
  cover?: boolean;
  embedded?: boolean;
  onPageChange?: (id: string, at?: string) => void;
}): ReactNode;
