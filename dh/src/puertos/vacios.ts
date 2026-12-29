// Piezas del autor del motor que esta mesa no usa: se quedan vacías.
type Props = Record<string, unknown>;

export function OverworldAuthoring(_props: Props) {
  return null;
}

export function RealmSettings(_props: Props) {
  return null;
}

export function NewRealm(_props: Props) {
  return null;
}

export function PlaceRealmDialog(_props: Props) {
  return null;
}

export function PlacePartOfDialog(_props: Props) {
  return null;
}

export function ExportMenu(_props: Props) {
  return null;
}

export const ExportDialog = (_props: Props) => null;

export function NpcReviewPanel(_props: Props) {
  return null;
}

// Ramas exclusivas de los turnos de 5e. Tiradas y errores de DH son filas propias.
export const RollCard = () => null;
export const RitualOutcomeCard = () => null;
export const HaltedTurnBanner = () => null;
export const CardReturnedNote = () => null;
export const InlineMessageEditor = () => null;

// La cabecera la pinta App una sola vez: dentro de las páginas del motor no hay otra.
export const AppHeader = (_props: Props) => null;
