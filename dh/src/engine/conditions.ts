import type { ConditionId } from '../shared/types.ts';

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function usesFemininePronouns(pronouns: string | undefined): boolean {
  if (!pronouns) return false;
  const words: string[] =
    pronouns
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}]+/gu) ?? [];
  return words.includes('ella') && !words.includes('el');
}

export function conditionLabel(value: string, who?: { pronouns?: string } | null): string {
  const key = normalize(value);
  let label: string;
  if (key === 'vulnerable') label = 'Vulnerable';
  else if (key === 'restrained' || key === 'apresado' || key === 'apresada') label = 'Apresado';
  else if (key === 'hidden' || key === 'oculto' || key === 'oculta') label = 'Oculto';
  else if (key === 'unconscious' || key === 'inconsciente') label = 'Inconsciente';
  else label = value;
  if (who && usesFemininePronouns(who.pronouns)) {
    if (label === 'Apresado') return 'Apresada';
    if (label === 'Oculto') return 'Oculta';
  }
  return label;
}

export function normalizeConditionId(name: string): ConditionId {
  const key = normalize(name);
  if (key === 'vulnerable') return 'vulnerable';
  if (key === 'restrained' || key === 'apresado' || key === 'apresada') return 'restrained';
  if (key === 'hidden' || key === 'oculto' || key === 'oculta') return 'hidden';
  if (key === 'unconscious' || key === 'inconsciente') return 'unconscious';
  return key.replace(/\s+/g, '_');
}

export function splitConditionName(value: string): { name: string; until?: string } {
  const trimmed = value.trim();
  const match = /^(.*?)\s*\(([^()]*)\)\s*$/su.exec(trimmed);
  if (!match) return { name: trimmed };
  const name = match[1]!.trim();
  const until = match[2]!.trim();
  if (!name) return { name: trimmed };
  return { name, ...(until ? { until } : {}) };
}

export function isShortConditionName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || /[.…]/u.test(trimmed)) return false;
  const words = trimmed.split(/\s+/u).filter(Boolean);
  if (words.length > 4) return false;
  const letters = trimmed.match(/\p{L}/gu)?.length ?? 0;
  return letters <= 30;
}
