import type { Character } from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { sheetOf } from './sheet.ts';

export function restAtHome(pc: Character, ix: ContentIndex): void {
  pc.status = 'alive';
  pc.marks = { hp: 0, stress: 0, armor: 0 };
  pc.conditions = [];
  pc.effects = [];
  pc.toggles = [];
  pc.used = {};
  pc.tokens = {};
  pc.beastformId = null;
  if (pc.companion) pc.companion.stress = 0;
  const hopeMax = sheetOf(pc, ix).hopeMax;
  pc.hope = Math.min(hopeMax, Math.max(pc.hope ?? 0, 2));
}

export function copyCharacter(
  pc: Character,
  ix: ContentIndex,
  o: { id: string; now: string },
): Character {
  const copy = structuredClone(pc);
  copy.id = o.id;
  copy.campaignId = null;
  copy.createdAt = o.now;
  copy.updatedAt = o.now;
  for (const connection of copy.story.connections) connection.withId = null;
  if (pc.status === 'dead') copy.scars = 0;
  restAtHome(copy, ix);
  return copy;
}
