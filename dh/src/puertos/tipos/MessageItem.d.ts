import type { ReactNode } from 'react';

export interface MensajeMotor {
  id: string;
  authorType: 'dm' | 'player';
  content: string;
  userId: string | null;
  characterId: string | null;
  aside?: boolean;
  draft?: boolean;
  voice?: ReactNode;
}

interface Ficha {
  id: string;
  userId: string;
  name: string;
  portrait: { url: string } | null;
  plate: string | null;
}

export interface Reparto {
  sheets: Ficha[];
  sheetsById: ReadonlyMap<string, Ficha>;
  membersById: ReadonlyMap<string, { name: string; avatar: { url: string } | null }>;
  cast: { kind: 'npc'; id: string; name: string; portraitUrl: string | null }[];
}

export function MessageItem(props: Reparto & {
  message: MensajeMotor;
  campaignId: string;
  mine: boolean;
  blocked: false;
  canRetryTurn: false;
  canIllustrate: false;
  rollsById: ReadonlyMap<string, never>;
  locationsById: ReadonlyMap<string, never>;
  mediaStatus: Record<string, never>;
}): ReactNode;
