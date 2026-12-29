import type { HTMLAttributes, RefObject } from 'react';

export type Camera = { zoom: number; x: number; y: number };

export interface BoardCameraOptions {
  enabled?: boolean;
  followTurn: boolean;
  turnTile: { x: number; y: number } | null;
  remote: unknown;
  onRemoteHandled: () => void;
  isDirector: boolean;
}

export interface BoardCamera {
  frameRef: RefObject<HTMLDivElement | null>;
  attachFrame: (element: HTMLDivElement | null) => void | (() => void);
  camera: Camera;
  eased: boolean;
  locked: boolean;
  canRelease: boolean;
  release: () => void;
  reset: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  centreOn: (tile: { x: number; y: number }, zoom?: number) => void;
  describe: () => { x: number; y: number; zoom: number } | null;
  frameProps: HTMLAttributes<HTMLDivElement>;
}

export function useBoardCamera(
  boardWidth: number,
  boardHeight: number,
  options: BoardCameraOptions,
): BoardCamera;
