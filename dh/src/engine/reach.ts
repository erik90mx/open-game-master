import type { Range } from '../shared/types.ts';

export const ORDEN_RANGO: Record<Range, number> = {
  melee: 0,
  veryClose: 1,
  close: 2,
  far: 3,
  veryFar: 4,
};

export interface ReachOptions {
  rolls: boolean;
  restrained?: boolean;
}

export function distanceTo(
  adv: { range: Range; engaged: readonly string[]; ranges?: Record<string, Range> },
  pcId: string,
): Range {
  return adv.engaged.includes(pcId) ? 'melee' : (adv.ranges?.[pcId] ?? adv.range);
}

export function dentroDeAlcance(
  alcance: Range | 'self' | undefined,
  distancia: Range,
): boolean {
  if (alcance === undefined) return true;
  if (alcance === 'self') return false;
  return ORDEN_RANGO[distancia] <= ORDEN_RANGO[alcance];
}

export function reachOf(range: Range, options: ReachOptions): Range;
export function reachOf(
  range: Range | 'self' | undefined,
  options: ReachOptions,
): Range | 'self' | undefined;
export function reachOf(
  range: Range | 'self' | undefined,
  options: ReachOptions,
): Range | 'self' | undefined {
  if (range === undefined || range === 'self') return range;
  if (!options.rolls || options.restrained) return range;
  return ORDEN_RANGO[range] >= ORDEN_RANGO.close ? range : 'close';
}
