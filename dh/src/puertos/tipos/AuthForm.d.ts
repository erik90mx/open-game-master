import type { ReactNode } from 'react';

export interface AuthFormSessionUser {
  id: string;
  username: string;
  avatar?: { url: string } | null;
  isAdmin?: boolean;
  canCreateCampaigns?: boolean;
  mustChangePassword?: boolean;
  deletionDueAt?: string | null;
}

export interface AuthFormProps {
  onAuthed: (user: AuthFormSessionUser) => void;
  joinCode?: string;
  returnTo?: string;
}

export default function AuthForm(props: AuthFormProps): ReactNode;
