import type { CSSProperties, ReactNode } from 'react';
import type { IconRef } from '@/lib/icons';

export function InfoChipList(props: {
  items: Array<{
    id?: string;
    name: string;
    text?: string | null;
    note?: string;
    grab?: boolean;
    lead?: { icon: IconRef; label: string; tone?: string; style?: CSSProperties };
  }>;
  emptyText?: string;
}): ReactNode;
