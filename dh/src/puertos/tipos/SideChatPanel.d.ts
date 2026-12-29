import type { ReactNode } from 'react';

export function SideChatPanel(props: {
  campaignId: string;
  members: readonly unknown[];
  meUserId: string;
  threads: readonly unknown[];
  refreshSideChat: () => Promise<void>;
  openThreadRequest: string | null;
  onOpenHandled: () => void;
}): ReactNode;
