import type { ReactNode } from 'react';

export type CodexKind = 'person' | 'place';

export function CodexEntrySheet(props: {
  campaignId: string;
  steersStory: boolean;
  picturesOn?: boolean;
  open: { kind: CodexKind; id: string } | null;
  onOpen: (next: { kind: CodexKind; id: string } | null) => void;
  refreshKey: string;
  onChanged: () => void;
  onRenamed: (rename: unknown) => void;
  onOpenWorld?: (ref: string) => void;
}): ReactNode;
