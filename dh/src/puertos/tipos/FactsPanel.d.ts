import type { ReactNode } from 'react';

export function FactsPanel(props: {
  campaignId: string;
  facts: readonly unknown[];
  steersStory: boolean;
  refreshFacts: () => Promise<void>;
}): ReactNode;
