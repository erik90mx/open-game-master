import type { Countdown, DualityOutcome } from '../shared/types.ts';

export function tickFor(kind: Countdown['kind'], outcome: DualityOutcome): number {
  switch (kind) {
    case 'each':
      return 1;
    case 'longRest':
      return 1;
    case 'manual':
      return 0;
    case 'progress':
      switch (outcome) {
        case 'crit':
          return 3;
        case 'successHope':
          return 2;
        case 'successFear':
          return 1;
        default:
          return 0;
      }
    case 'consequence':
      switch (outcome) {
        case 'successFear':
          return 1;
        case 'failHope':
          return 2;
        case 'failFear':
          return 3;
        default:
          return 0;
      }
  }
}

export function advance(cd: Countdown, by: number): { cd: Countdown; fired: boolean } {
  if (by <= 0) return { cd: { ...cd }, fired: false };
  const next = cd.now - by;
  if (next > 0) return { cd: { ...cd, now: next }, fired: false };
  if (cd.loop) return { cd: { ...cd, now: cd.start }, fired: true };
  return { cd: { ...cd, now: 0 }, fired: true };
}
