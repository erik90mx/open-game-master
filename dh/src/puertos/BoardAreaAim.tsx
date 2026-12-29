// Esta mesa no apunta áreas de conjuros de 5e sobre el tablero: la capa
// existe para que BattleMapGrid la monte, pero no dibuja nada.
export type AreaAimOverlay = {
  tone: string;
  set: unknown;
  ghost: unknown;
  setKey: string;
};

export function AreaAimLayer(_props: { aim?: AreaAimOverlay | null; width?: number }): null {
  return null;
}
