import type { Game } from '../engine/game.ts';
import { startSession } from '../engine/rest.ts';

const SIX_HOURS = 6 * 60 * 60 * 1000;

export function touchSession(g: Game): void {
  const now = Date.parse(g.now);
  const last = Date.parse(g.c.session?.lastActivityAt ?? '');
  if (Number.isFinite(now) && Number.isFinite(last) && now - last > SIX_HOURS) {
    startSession(g);
    g.c.session.lastActivityAt = g.now;
    return;
  }
  if (g.c.session) g.c.session.lastActivityAt = g.now;
}
