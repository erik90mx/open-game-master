import type { ReactNode } from 'react';

export function CodexPanel(props: {
  campaignId: string;
  steersStory: boolean;
  refreshKey?: number | string;
  picturesOn?: boolean;
  onOpenWorld?: (ref: string) => void;
}): ReactNode;
