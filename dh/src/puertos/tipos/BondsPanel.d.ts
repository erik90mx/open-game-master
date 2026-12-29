import type { ReactNode } from 'react';

export function BondsPanel(props: {
  campaignId: string;
  refreshKey: number | string;
  sheets?: readonly unknown[];
  meUserId?: string;
  livingVersion?: number;
}): ReactNode;
