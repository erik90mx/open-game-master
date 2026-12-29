import type { ReactNode } from 'react';

export function NotesPanel(props: {
  campaignId: string;
  notes: readonly unknown[];
  members: readonly unknown[];
  meUserId: string;
  steersStory: boolean;
  refreshNotes: () => Promise<void>;
}): ReactNode;
