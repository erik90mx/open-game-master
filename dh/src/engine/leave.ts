import type { Pending } from '../shared/types.ts';
import { opResult, removePending } from './game.ts';
import type { Game, OpResult } from './game.ts';
import { finishRest } from './rest.ts';

export function leave(g: Game, characterId: string): OpResult | null {
  const pc = g.pcs.get(characterId);
  const member = g.c.members.find((entry) => entry.characterId === characterId);
  const name = pc?.name ?? member?.name ?? characterId;
  const beforePending = g.c.turn.pending;
  let changed = false;
  let removedOwnWait = false;

  const initial = [g.c.turn.pending, ...g.c.turn.queue].filter(
    (entry): entry is Pending => entry !== null,
  );

  const leaderGroups = new Set<string>();
  for (const pending of initial) {
    if (pending.type === 'roll' && pending.group?.leaderId === characterId) {
      leaderGroups.add(pending.group.id);
    }
  }

  for (const pending of initial) {
    const own =
      'characterId' in pending &&
      pending.characterId === characterId &&
      (pending.type === 'roll' || pending.type === 'damage' || pending.type === 'death');
    const group =
      pending.type === 'roll' && Boolean(pending.group && leaderGroups.has(pending.group.id));
    if (!own && !group) continue;
    const ownCurrent =
      pending === beforePending &&
      (own ||
        (pending.type === 'roll' && pending.group?.leaderId === characterId));
    removePending(g, pending);
    changed = true;
    if (ownCurrent) removedOwnWait = true;
  }

  let restResult: OpResult | null = null;
  for (const pending of initial) {
    if (pending.type !== 'rest') continue;
    const stillPending =
      g.c.turn.pending === pending || g.c.turn.queue.includes(pending);
    if (!stillPending) continue;
    let restChanged = false;
    if (characterId in pending.choices) {
      delete pending.choices[characterId];
      restChanged = true;
    }
    for (const ownerId of Object.keys(pending.choices)) {
      const moves = pending.choices[ownerId];
      if (!moves) continue;
      const filtered = moves.filter(
        (move) => !('targetId' in move) || move.targetId !== characterId,
      );
      if (filtered.length !== moves.length) {
        pending.choices[ownerId] = filtered;
        restChanged = true;
      }
    }
    if (!restChanged) continue;
    changed = true;
    const allChosen = Object.values(pending.choices).every((choice) => choice !== null);
    if (allChosen && g.c.turn.pending === pending) {
      restResult = finishRest(g);
    }
  }

  for (const adversary of g.c.scene.adversaries) {
    if (!adversary.engaged.includes(characterId)) continue;
    adversary.engaged = adversary.engaged.filter((entry) => entry !== characterId);
    changed = true;
  }

  for (const adversary of g.c.scene.adversaries) {
    if (adversary.ranges && characterId in adversary.ranges) {
      delete adversary.ranges[characterId];
      changed = true;
    }
  }

  const board = g.c.scene.board;
  if (board?.tokens.some((token) => token.id === characterId)) {
    board.tokens = board.tokens.filter((token) => token.id !== characterId);
    delete board.from[characterId];
    changed = true;
  } else if (board) {
    delete board.from[characterId];
  }

  if (restResult) return restResult;
  if (!changed) return null;
  if (removedOwnWait && g.c.turn.pending === null && g.c.turn.queue.length === 0) {
    const line = `${name} se va de la escena`;
    return opResult([line], `${line}.`);
  }
  return opResult([], '');
}
