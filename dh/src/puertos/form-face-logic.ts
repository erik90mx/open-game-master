// Esta mesa no dibuja formas de personaje en el tablero: BattleMapGrid recibe
// sus hojas vacías y los retratos van por `faces`. El puerto evita que el panel
// del tablero arrastre al inicial las placas de retrato del motor.
export type FormSheet = {
  name: string;
  wildShape?: { form: string; type?: string } | null;
  conditions?: readonly string[] | null;
};

export function inMist(_conditions: readonly string[] | null | undefined): boolean {
  return false;
}

export function sheetFormFace(_sheet: FormSheet, _genre?: string | null): string | null {
  return null;
}
