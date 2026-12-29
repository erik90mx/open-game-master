import type { Game } from '../engine/game.ts';
import { leave } from '../engine/leave.ts';
import type { Character, Member } from '../shared/types.ts';
import type { AppContext } from './context.ts';

export function freeSeat(
  context: AppContext,
  g: Game,
  member: Member,
): { character: Character | null; guide: string | null } {
  const byMember = member.characterId
    ? g.pcs.get(member.characterId) ?? context.db.getCharacter(member.characterId)
    : null;
  const character =
    byMember ?? [...g.pcs.values()].find((pc) => pc.userId === member.userId) ?? null;
  const id = character?.id ?? member.characterId ?? null;
  let guide: string | null = null;
  if (id) {
    const left = leave(g, id);
    if (g.c.status === 'playing') guide = left ? left.guide : null;
  }
  if (character && character.campaignId === g.c.id) {
    character.campaignId = null;
    character.updatedAt = g.now || context.now();
    context.db.saveCharacter(character);
    if (g.pcs.has(character.id)) g.pcs.delete(character.id);
  }
  member.characterId = null;
  if (g.c.status === 'playing') {
    if (id) {
      member.previous = {
        characterId: id,
        level: (character?.level ?? 0) + (character?.levelsPending ?? 0),
      };
    }
    g.c.turn.suggestions = [];
  }
  return { character, guide };
}

export function quietTable(context: AppContext, g: Game): void {
  g.c.turn.status = 'idle';
  g.c.turn.error = null;
  context.db.deleteTurn(g.c.id);
}
