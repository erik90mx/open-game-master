import type { ReactNode } from 'react';

export function RulebookDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startAt?: string;
  startAnchor?: string;
}): ReactNode;
