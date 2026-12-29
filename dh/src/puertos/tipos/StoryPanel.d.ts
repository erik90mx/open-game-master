import type { ReactNode } from 'react';

export function StoryPanel(props: {
  campaignId: string;
  chapters: readonly unknown[];
  steersStory: boolean;
}): ReactNode;
