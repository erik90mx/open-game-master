// El tablero solo pregunta si un botín tirado es armadura para su icono.
// La mesa no usa las reglas de armaduras de 5e.
export function matchArmor(_item: unknown): undefined {
  return undefined;
}

// En esta mesa siempre se dice qué se lleva puesto: las filas lo traen en su
// campo equipped, sin la adivinanza de 5e para fichas viejas.
export function wearingIsExplicit(_equipment?: unknown): boolean {
  return true;
}
