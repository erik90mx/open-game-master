import type { ReactNode } from 'react';

export interface ChangePasswordFormProps {
  currentPassword?: string;
  lockCurrent?: boolean;
  submitLabel?: string;
  onChanged: () => void;
}

export function ChangePasswordForm(props: ChangePasswordFormProps): ReactNode;
