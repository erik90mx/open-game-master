// Personajes del motor: solo la ficha que piden las notas.
import { peticionActual } from './peticion.ts';

export function getSheetById(
  sheetId: string,
): { id: string; campaignId: string | null; userId: string } | null {
  const peticion = peticionActual();
  const character = peticion.db.getCharacter(sheetId);
  if (!character) return null;
  return {
    id: character.id,
    campaignId: character.campaignId ?? peticion.campaignId,
    userId: character.userId,
  };
}
