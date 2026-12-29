import type { ReactNode } from 'react';

export interface BoardCameraControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  followTurn: boolean | null;
  onFollowTurn: () => void;
  onDirect?: (mode: 'pull' | 'lock' | 'free') => void;
}

export function BoardCameraControls(props: BoardCameraControlsProps): ReactNode;
