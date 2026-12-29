import { RuleError } from './error.ts';

export interface EncounterEntry {
  type: string;
  tier: number;
  count?: number;
}

export interface EncounterRating {
  cost: number;
  budget: number;
  level: 'fácil' | 'justo' | 'difícil' | 'mortal';
  note: string;
}

export function budgetFor(pcs: number): number {
  return 3 * pcs + 2;
}

function costPerEntry(type: string): number {
  switch (type) {
    case 'minion':
      return 1;
    case 'social':
    case 'support':
      return 1;
    case 'horde':
    case 'ranged':
    case 'skulk':
    case 'standard':
      return 2;
    case 'leader':
      return 3;
    case 'bruiser':
      return 4;
    case 'solo':
    case 'colossus':
      return 5;
    default:
      throw new RuleError(`Tipo de adversario desconocido: ${type}`);
  }
}

export function costOf(list: readonly EncounterEntry[], pcs: number): number {
  const party = Math.max(1, Math.trunc(pcs));
  let total = 0;
  for (const entry of list) {
    const count = Math.max(0, Math.trunc(entry.count ?? 1));
    if (count === 0) continue;
    if (entry.type === 'minion') {
      total += Math.ceil(count / party);
    } else {
      total += costPerEntry(entry.type) * count;
    }
  }
  return total;
}

export function rateEncounter(
  list: readonly EncounterEntry[],
  pcs: number,
  partyTier: number,
): EncounterRating {
  let cost = costOf(list, pcs);
  const budget = budgetFor(pcs);
  const notes: string[] = [];
  const active = list.filter((entry) => Math.max(0, Math.trunc(entry.count ?? 1)) > 0);

  const soloCount = active
    .filter((entry) => entry.type === 'solo')
    .reduce((sum, entry) => sum + Math.max(0, Math.trunc(entry.count ?? 1)), 0);
  if (soloCount >= 2) {
    cost -= 2;
    notes.push('−2 por dos o más solitarios');
  }

  if (active.some((entry) => entry.tier < partyTier)) {
    cost += 1;
    notes.push('+1 por un adversario de rango menor');
  }

  const heavyTypes = new Set(['bruiser', 'horde', 'leader', 'solo']);
  if (active.length > 0 && !active.some((entry) => heavyTypes.has(entry.type))) {
    cost += 1;
    notes.push('+1 sin brutos, hordas, líderes ni solitarios');
  }

  cost = Math.max(0, cost);

  let level: EncounterRating['level'];
  if (cost < budget) level = 'fácil';
  else if (cost === budget) level = 'justo';
  else if (cost <= budget + 2) level = 'difícil';
  else level = 'mortal';

  const adjustmentText = notes.length > 0 ? `Ajustes: ${notes.join('; ')}. ` : 'Sin ajustes. ';
  const note = `${adjustmentText}Costo ${cost} de ${budget}: ${level}.`;
  return { cost, budget, level, note };
}
