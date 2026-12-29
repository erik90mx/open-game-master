// Moderación del motor: los bloqueos vienen de los ajustes comunes.
import { estanBloqueados } from "./ajustes.ts";

export function contactBlocked(userA: string, userB: string): boolean {
  return estanBloqueados(userA, userB);
}
