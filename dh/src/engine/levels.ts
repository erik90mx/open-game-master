import { RuleError } from './error.ts';
import { event, joinSentences, opResult } from './game.ts';
import type { Game, OpResult } from './game.ts';

export function grantLevel(g: Game): OpResult {
  if (g.pcs.size === 0) throw new RuleError('No hay personajes a los que conceder nivel.');
  const lines: string[] = [];
  const raised: { pc: { name: string; level: number; levelsPending: number }; target: number }[] = [];
  for (const pc of g.pcs.values()) {
    if (pc.status === 'dead' || pc.status === 'retired') continue;
    if (pc.level + pc.levelsPending >= 10) {
      lines.push(`${pc.name} ya está en el nivel máximo`);
      continue;
    }
    pc.levelsPending += 1;
    raised.push({ pc, target: pc.level + pc.levelsPending });
  }
  if (raised.length > 0) {
    const groupLevel = Math.max(...raised.map((entry) => entry.target));
    lines.unshift(`El grupo sube a nivel ${groupLevel}`);
    for (const entry of raised) {
      if (entry.target !== groupLevel) {
        lines.push(`${entry.pc.name} sube a nivel ${entry.target}`);
      }
    }
  }
  event(g, 'level', lines);
  const guide = lines.length > 0 ? joinSentences(lines) : 'Nivel concedido al grupo.';
  return opResult(lines, guide);
}
